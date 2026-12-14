import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import {
  BookingStatus,
  CardBrand,
  FlightStatus,
  hashSessionId,
  SeatClass,
  SeatStatus,
  type ApiErrorResponse,
  type BookingConfirmationDTO,
  type CreateBookingRequest,
  type FlightSeatMapDTO,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { PnrCollisionError, SeatNotFoundError } from '../src/bookings/booking.errors';
import {
  BOOKINGS_REPOSITORY,
  type BookingsRepositoryPort,
  type NewBooking,
} from '../src/bookings/ports/bookings-repository.port';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { Flight } from '../src/flights/flight.entity';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../src/seats/ports/seat-lock.port';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import {
  EXPIRATIONS_KEY,
  expirationMember,
  HOLDERS_KEY,
  lockKey,
  sessionLocksKey,
} from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'BPA';
const DESTINATION = 'BPB';
const day = addDaysUtc(todayUtc(), 3);
const CARD_NUMBER = '4242424242424242';
const CVV = '987';
const DOCUMENT = 'CC1029384756';

describe('/api/bookings (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  let flightNumber = 0;
  const flights: Flight[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
  });

  afterAll(async () => {
    for (const flight of flights) {
      const keys = await redis.keys(`*${flight.id}*`);
      if (keys.length > 0) await redis.del(...keys);
      const members = (await redis.zrange(EXPIRATIONS_KEY, 0, -1)).filter((m) =>
        m.startsWith(`${flight.id}:`),
      );
      if (members.length > 0) {
        await redis.zrem(EXPIRATIONS_KEY, ...members);
        await redis.hdel(HOLDERS_KEY, ...members);
      }
    }
    // X5: the fixture deletes the bookings of these flights first (D3 keeps flights with bookings).
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  /** 6 seats: 1A is Business ×1.8, the rest Economy ×1; base price 200000. */
  async function newFlight() {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `BP-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T09:${String(flightNumber).padStart(2, '0')}:00Z`,
      durationMinutes: 75,
      basePrice: 200_000,
      seats: 6,
    });
    flights.push(flight);
    const repo = db.getRepository(Seat);
    const seats = await repo.find({
      where: { flightId: flight.id },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    await repo.update(seats[0].id, { seatClass: SeatClass.BUSINESS, priceModifier: 1.8 });
    return {
      flight,
      seats: await repo.find({
        where: { flightId: flight.id },
        order: { rowNumber: 'ASC', columnLetter: 'ASC' },
      }),
    };
  }

  function lock(flightId: string, seatId: string, sessionId: string) {
    return request(app.getHttpServer())
      .post(`/api/flights/${flightId}/seats/${seatId}/lock`)
      .send({ sessionId })
      .expect(200);
  }

  function body(flightId: string, seatIds: string[], bags: number[] = []): CreateBookingRequest {
    return {
      flightId,
      contactEmail: 'Ana@Example.com',
      passengers: seatIds.map((seatId, i) => ({
        seatId,
        fullName: i === 0 ? 'Ana Pérez' : `Pasajero ${'ABCDEF'[i]}`,
        documentNumber: `${DOCUMENT}${i}`.slice(0, 20),
        extraBaggageCount: bags[i] ?? 0,
      })),
      payment: { cardHolder: 'Ana Pérez', cardNumber: CARD_NUMBER, expiry: '12/99', cvv: CVV },
    };
  }

  function book(
    payload: unknown,
    headers: Record<string, string | undefined> = {
      'x-session-id': randomUUID(),
      'idempotency-key': randomUUID(),
    },
  ) {
    const req = request(app.getHttpServer()).post('/api/bookings');
    for (const [name, value] of Object.entries(headers)) if (value) req.set(name, value);
    return req.send(payload as object);
  }

  function getBooking(pnr: string, sessionId?: string) {
    const req = request(app.getHttpServer()).get(`/api/bookings/${pnr}`);
    if (sessionId) req.set('x-session-id', sessionId);
    return req;
  }

  async function bookingCount(flightId: string): Promise<number> {
    const [{ count }] = await db.query(
      `SELECT count(*)::int AS count FROM bookings WHERE flight_id = $1`,
      [flightId],
    );
    return count;
  }

  async function seatRows(ids: string[]): Promise<Seat[]> {
    return db
      .getRepository(Seat)
      .find({ where: ids.map((id) => ({ id })), order: { rowNumber: 'ASC', columnLetter: 'ASC' } });
  }

  async function lockedHeld(flightId: string, sessionId: string, seatIds: string[]) {
    for (const seatId of seatIds) await lock(flightId, seatId, sessionId);
  }

  describe('POST /api/bookings', () => {
    it('books the held seats: 201, BOOKED in PostgreSQL, server prices, no lock left in Redis', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      const ids = [seats[0].id, seats[1].id];
      await lockedHeld(flight.id, sessionId, ids);
      const idempotencyKey = randomUUID();

      const res = await book(body(flight.id, ids, [1, 0]), {
        'x-session-id': sessionId,
        'idempotency-key': idempotencyKey,
      }).expect(201);
      const dto = res.body as BookingConfirmationDTO;

      expect(dto).toMatchObject({
        pnrCode: expect.stringMatching(/^[A-HJ-NP-Z2-9]{6}$/),
        status: BookingStatus.CONFIRMED,
        flight: {
          flightId: flight.id,
          flightNumber: flight.flightNumber,
          origin: ORIGIN,
          destination: DESTINATION,
          departureTime: flight.departureTime.toISOString(),
          arrivalTime: flight.arrivalTime.toISOString(),
        },
        // 200000 × 1.8 = 360000 (1A Business) + 200000 (1B); one bag × 120000.
        seatsSubtotalCop: 560_000,
        baggageTotalCop: 120_000,
        totalAmountCop: 680_000,
        cardBrand: CardBrand.VISA,
        cardLast4: '4242',
      });
      expect(dto.items).toEqual([
        {
          seatId: seats[0].id,
          seatNumber: '1A',
          seatClass: SeatClass.BUSINESS,
          passengerFullName: 'Ana Pérez',
          seatPriceCop: 360_000,
          extraBaggageCount: 1,
          baggageFeeCop: 120_000,
        },
        {
          seatId: seats[1].id,
          seatNumber: '1B',
          seatClass: SeatClass.ECONOMY,
          passengerFullName: 'Pasajero B',
          seatPriceCop: 200_000,
          extraBaggageCount: 0,
          baggageFeeCop: 0,
        },
      ]);
      expect(Date.parse(dto.createdAt)).not.toBeNaN();
      for (const secret of [CARD_NUMBER, `"${CVV}"`, DOCUMENT, sessionId, 'cardNumber', 'cvv']) {
        expect(res.text).not.toContain(secret);
      }

      const booked = await seatRows(ids);
      expect(booked.map((s) => [s.status, s.version])).toEqual([
        [SeatStatus.BOOKED, seats[0].version + 1],
        [SeatStatus.BOOKED, seats[1].version + 1],
      ]);
      const untouched = await seatRows([seats[2].id]);
      expect(untouched[0]).toMatchObject({
        status: SeatStatus.AVAILABLE,
        version: seats[2].version,
      });

      for (const seatId of ids) {
        expect(await redis.exists(lockKey(flight.id, seatId))).toBe(0);
        expect(await redis.zscore(EXPIRATIONS_KEY, expirationMember(flight.id, seatId))).toBeNull();
        expect(await redis.hget(HOLDERS_KEY, expirationMember(flight.id, seatId))).toBeNull();
      }
      expect(await redis.smembers(sessionLocksKey(flight.id, sessionId))).toEqual([]);

      const map = await request(app.getHttpServer())
        .get(`/api/flights/${flight.id}/seats`)
        .expect(200);
      const statuses = (map.body as FlightSeatMapDTO).seats.filter((s) => ids.includes(s.id));
      expect(statuses.map((s) => s.status)).toEqual([SeatStatus.BOOKED, SeatStatus.BOOKED]);
    });

    it('persists only the card brand and last 4: no column holds the card number or the CVV', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lockedHeld(flight.id, sessionId, [seats[2].id]);
      const idempotencyKey = randomUUID();

      const res = await book(body(flight.id, [seats[2].id], [2]), {
        'x-session-id': sessionId,
        'idempotency-key': idempotencyKey,
      }).expect(201);

      const [row] = await db.query(
        `SELECT to_jsonb(b) AS row FROM bookings b WHERE pnr_code = $1`,
        [res.body.pnrCode],
      );
      expect(Object.keys(row.row).sort()).toEqual(
        [
          'baggage_total_cop',
          'card_brand',
          'card_last4',
          'contact_email',
          'created_at',
          'flight_id',
          'id',
          'idempotency_key',
          'pnr_code',
          'seats_subtotal_cop',
          'session_hash',
          'status',
          'total_amount_cop',
        ].sort(),
      );
      expect(row.row).toMatchObject({
        card_brand: 'VISA',
        card_last4: '4242',
        contact_email: 'ana@example.com',
        idempotency_key: idempotencyKey,
        session_hash: await hashSessionId(sessionId),
        seats_subtotal_cop: 200_000,
        baggage_total_cop: 240_000,
        total_amount_cop: 440_000,
      });
      const items = await db.query(
        `SELECT to_jsonb(i) AS row FROM booking_items i JOIN bookings b ON b.id = i.booking_id
         WHERE b.pnr_code = $1`,
        [res.body.pnrCode],
      );
      expect(items).toHaveLength(1);
      expect(items[0].row).toMatchObject({
        seat_id: seats[2].id,
        passenger_full_name: 'Ana Pérez',
        passenger_document: `${DOCUMENT}0`,
        seat_price_cop: 200_000,
        extra_baggage_count: 2,
        baggage_fee_cop: 240_000,
      });
      const everything = JSON.stringify([row, items]);
      expect(everything).not.toContain(CARD_NUMBER);
      expect(everything).not.toContain(`"${CVV}"`);
      expect(everything).not.toContain(sessionId);
    });

    it('books a subset of the held seats and keeps the other lock', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lockedHeld(flight.id, sessionId, [seats[3].id, seats[4].id]);

      await book(body(flight.id, [seats[3].id]), {
        'x-session-id': sessionId,
        'idempotency-key': randomUUID(),
      }).expect(201);

      expect(await redis.exists(lockKey(flight.id, seats[3].id))).toBe(0);
      expect(await redis.exists(lockKey(flight.id, seats[4].id))).toBe(1);
      expect(await redis.smembers(sessionLocksKey(flight.id, sessionId))).toEqual([seats[4].id]);
      expect((await seatRows([seats[4].id]))[0].status).toBe(SeatStatus.AVAILABLE);
    });

    describe('400 — nothing is written', () => {
      let flight: Flight;
      let seats: Seat[];
      const sessionId = randomUUID();

      beforeAll(async () => {
        ({ flight, seats } = await newFlight());
        await lockedHeld(flight.id, sessionId, [seats[0].id, seats[1].id]);
      });

      afterEach(async () => {
        expect(await bookingCount(flight.id)).toBe(0);
        expect((await seatRows([seats[0].id, seats[1].id])).map((s) => s.status)).toEqual([
          SeatStatus.AVAILABLE,
          SeatStatus.AVAILABLE,
        ]);
      });

      const headers = () => ({ 'x-session-id': sessionId, 'idempotency-key': randomUUID() });

      it('an expired card', async () => {
        const payload = body(flight.id, [seats[0].id]);
        payload.payment.expiry = '01/20';
        const res = await book(payload, headers()).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'payment.expiry', message: 'La tarjeta está vencida' },
        ]);
        expect(res.text).not.toContain(CARD_NUMBER);
      });

      it('a card number that fails Luhn', async () => {
        const payload = body(flight.id, [seats[0].id]);
        payload.payment.cardNumber = '4242424242424241';
        const res = await book(payload, headers()).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'payment.cardNumber', message: 'Número de tarjeta inválido' },
        ]);
        expect(res.text).not.toContain('4242424242424241');
      });

      it('extraBaggageCount = 3', async () => {
        const res = await book(body(flight.id, [seats[0].id], [3]), headers()).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          {
            field: 'passengers.0.extraBaggageCount',
            message: 'Debe ser un número entero entre 0 y 2',
          },
        ]);
      });

      it('a repeated seatId', async () => {
        const res = await book(body(flight.id, [seats[0].id, seats[0].id]), headers()).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'passengers', message: 'Cada pasajero debe tener un asiento distinto' },
        ]);
      });

      it.each([0, 7])('%i passengers', async (count) => {
        const ids = Array.from({ length: count }, () => randomUUID());
        const res = await book(body(flight.id, ids), headers()).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'passengers', message: 'Debe tener entre 1 y 6 pasajeros' },
        ]);
      });

      it.each([
        ['x-session-id missing', { 'idempotency-key': randomUUID() }, 'x-session-id'],
        [
          'x-session-id not a UUID v4',
          { 'x-session-id': 'abc', 'idempotency-key': randomUUID() },
          'x-session-id',
        ],
        ['idempotency-key missing', { 'x-session-id': sessionId }, 'idempotency-key'],
        [
          'idempotency-key not a UUID v4',
          { 'x-session-id': sessionId, 'idempotency-key': 'a8098c1a-f86e-11da-bd1a-00112444be1e' },
          'idempotency-key',
        ],
      ])('%s', async (_case, hdrs, field) => {
        const res = await book(body(flight.id, [seats[0].id]), hdrs).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field, message: 'Debe ser un UUID v4' },
        ]);
      });

      it('client totals or any property outside the contract', async () => {
        const res = await book(
          { ...body(flight.id, [seats[0].id]), totalAmountCop: 1 },
          headers(),
        ).expect(400);
        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'totalAmountCop', message: 'Campo no permitido' },
        ]);
      });
    });

    describe('404', () => {
      it('an unknown flight', async () => {
        const res = await book(body(randomUUID(), [randomUUID()])).expect(404);
        expect((res.body as ApiErrorResponse).message).toBe('Vuelo no encontrado');
      });

      it('an unknown seat or a seat of another flight (X1), before checking the locks', async () => {
        const { flight, seats } = await newFlight();
        const { seats: otherSeats } = await newFlight();
        const sessionId = randomUUID();
        await lockedHeld(flight.id, sessionId, [seats[0].id]);
        const headers = () => ({ 'x-session-id': sessionId, 'idempotency-key': randomUUID() });

        for (const stranger of [randomUUID(), otherSeats[0].id]) {
          const res = await book(body(flight.id, [seats[0].id, stranger]), headers()).expect(404);
          expect((res.body as ApiErrorResponse).message).toBe('Asiento no encontrado');
        }
        expect(await bookingCount(flight.id)).toBe(0);
        expect(await redis.exists(lockKey(flight.id, seats[0].id))).toBe(1);
      });
    });

    describe('409 — PostgreSQL and the other locks stay untouched', () => {
      it('a lock that expired, with its seat number (A1)', async () => {
        const { flight, seats } = await newFlight();
        const sessionId = randomUUID();
        await lockedHeld(flight.id, sessionId, [seats[1].id]);

        const res = await book(body(flight.id, [seats[1].id, seats[4].id]), {
          'x-session-id': sessionId,
          'idempotency-key': randomUUID(),
        }).expect(409);

        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'seatIds', message: '1E' },
        ]);
        expect(await bookingCount(flight.id)).toBe(0);
        expect((await seatRows([seats[1].id, seats[4].id])).map((s) => s.status)).toEqual([
          SeatStatus.AVAILABLE,
          SeatStatus.AVAILABLE,
        ]);
        expect(await redis.exists(lockKey(flight.id, seats[1].id))).toBe(1);
      });

      it('a lock held by another session', async () => {
        const { flight, seats } = await newFlight();
        const mine = randomUUID();
        const theirs = randomUUID();
        await lockedHeld(flight.id, mine, [seats[0].id]);
        await lockedHeld(flight.id, theirs, [seats[2].id]);

        const res = await book(body(flight.id, [seats[2].id, seats[0].id]), {
          'x-session-id': mine,
          'idempotency-key': randomUUID(),
        }).expect(409);

        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'seatIds', message: '1C' },
        ]);
        expect(res.text).not.toContain(theirs);
        expect(await bookingCount(flight.id)).toBe(0);
        const theirLock = JSON.parse((await redis.get(lockKey(flight.id, seats[2].id))) as string);
        expect(theirLock.sessionId).toBe(theirs);
      });

      it('a seat already BOOKED in PostgreSQL, even with a lock in Redis', async () => {
        const { flight, seats } = await newFlight();
        const sessionId = randomUUID();
        await lockedHeld(flight.id, sessionId, [seats[0].id, seats[5].id]);
        await db.getRepository(Seat).update(seats[5].id, { status: SeatStatus.BOOKED });

        const res = await book(body(flight.id, [seats[0].id, seats[5].id]), {
          'x-session-id': sessionId,
          'idempotency-key': randomUUID(),
        }).expect(409);

        expect((res.body as ApiErrorResponse).errors).toEqual([
          { field: 'seatIds', message: '1F' },
        ]);
        expect(await bookingCount(flight.id)).toBe(0);
        expect((await seatRows([seats[0].id]))[0]).toMatchObject({
          status: SeatStatus.AVAILABLE,
          version: seats[0].version,
        });
        expect(await redis.exists(lockKey(flight.id, seats[0].id))).toBe(1);
      });
    });
  });

  describe('GET /api/bookings/:pnrCode', () => {
    let created: BookingConfirmationDTO;
    const owner = randomUUID();

    beforeAll(async () => {
      const { flight, seats } = await newFlight();
      await lockedHeld(flight.id, owner, [seats[0].id]);
      const res = await book(body(flight.id, [seats[0].id], [1]), {
        'x-session-id': owner,
        'idempotency-key': randomUUID(),
      }).expect(201);
      created = res.body as BookingConfirmationDTO;
    });

    it('answers 200 with the same confirmation to its owner', async () => {
      const res = await getBooking(created.pnrCode, owner).expect(200);
      expect(res.body).toEqual(created);
      expect(res.text).not.toContain(DOCUMENT);
    });

    it('accepts the PNR in lowercase (A2)', async () => {
      const res = await getBooking(created.pnrCode.toLowerCase(), owner).expect(200);
      expect(res.body.pnrCode).toBe(created.pnrCode);
    });

    it('answers the same 404 to another session and for an unknown PNR', async () => {
      const foreign = await getBooking(created.pnrCode, randomUUID()).expect(404);
      const unknownPnr = created.pnrCode === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
      const unknown = await getBooking(unknownPnr, owner).expect(404);
      expect(foreign.body).toEqual(unknown.body);
      expect(foreign.body).toEqual({
        statusCode: 404,
        error: 'Not Found',
        message: 'Reserva no encontrada',
        errors: [],
      });
    });

    it('answers 400 for a malformed PNR or session header', async () => {
      const pnr = await getBooking('ABC10O', owner).expect(400);
      expect((pnr.body as ApiErrorResponse).errors).toEqual([
        { field: 'pnrCode', message: 'Código de reserva inválido' },
      ]);
      const header = await getBooking(created.pnrCode).expect(400);
      expect((header.body as ApiErrorResponse).errors).toEqual([
        { field: 'x-session-id', message: 'Debe ser un UUID v4' },
      ]);
    });
  });

  describe('TypeormBookingsRepository.confirm (integration)', () => {
    let repository: BookingsRepositoryPort;

    beforeAll(() => {
      repository = app.get(BOOKINGS_REPOSITORY);
    });

    function newBooking(flightId: string, seatIds: string[], pnrCode: string): NewBooking {
      return {
        pnrCode,
        flightId,
        idempotencyKey: randomUUID(),
        sessionHash: 'a'.repeat(64),
        contactEmail: 'ana@example.com',
        seatsSubtotalCop: 200_000 * seatIds.length,
        baggageTotalCop: 0,
        totalAmountCop: 200_000 * seatIds.length,
        cardBrand: CardBrand.VISA,
        cardLast4: '4242',
        items: seatIds.map((seatId) => ({
          seatId,
          passengerFullName: 'Ana Pérez',
          passengerDocument: 'CC12345',
          seatPriceCop: 200_000,
          extraBaggageCount: 0,
          baggageFeeCop: 0,
        })),
      };
    }

    it('rejects a seat of another flight inside the transaction and writes nothing (X6)', async () => {
      const { flight, seats } = await newFlight();
      const { seats: otherSeats } = await newFlight();

      await expect(
        repository.confirm(newBooking(flight.id, [seats[0].id, otherSeats[0].id], 'XSX234')),
      ).rejects.toBeInstanceOf(SeatNotFoundError);

      expect(await bookingCount(flight.id)).toBe(0);
      expect((await seatRows([seats[0].id, otherSeats[0].id])).map((s) => s.status)).toEqual([
        SeatStatus.AVAILABLE,
        SeatStatus.AVAILABLE,
      ]);
    });

    it('reports a PNR collision and rolls the whole transaction back (X4)', async () => {
      const { flight, seats } = await newFlight();
      const first = await repository.confirm(newBooking(flight.id, [seats[0].id], 'XCL234'));
      expect(first.booking.pnrCode).toBe('XCL234');

      await expect(
        repository.confirm(newBooking(flight.id, [seats[1].id], 'XCL234')),
      ).rejects.toBeInstanceOf(PnrCollisionError);

      expect(await bookingCount(flight.id)).toBe(1);
      expect((await seatRows([seats[1].id]))[0]).toMatchObject({
        status: SeatStatus.AVAILABLE,
        version: seats[1].version,
      });
      const [{ count }] = await db.query(
        `SELECT count(*)::int AS count FROM booking_items WHERE seat_id = $1`,
        [seats[1].id],
      );
      expect(count).toBe(0);
    });
  });

  describe('idempotency, concurrency, flight status and resilience (S3)', () => {
    it('returns 200 with the same booking on sequential retry, even with a different body (Q2)', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      const key = randomUUID();
      await lock(flight.id, seats[0].id, sessionId);

      const first = await book(body(flight.id, [seats[0].id]), {
        'x-session-id': sessionId,
        'idempotency-key': key,
      }).expect(201);

      const replay = await book(body(flight.id, [seats[0].id], [2]), {
        'x-session-id': sessionId,
        'idempotency-key': key,
      }).expect(200);

      expect(replay.body).toEqual(first.body);
      expect(await bookingCount(flight.id)).toBe(1);
    });

    it('2 simultaneous POSTs with the same idempotency-key create 1 booking and 1 PNR (201 + 200)', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      const key = randomUUID();
      await lock(flight.id, seats[0].id, sessionId);
      await lock(flight.id, seats[1].id, sessionId);
      const payload = body(flight.id, [seats[0].id, seats[1].id], [1, 0]);

      const [a, b] = await Promise.all([
        book(payload, { 'x-session-id': sessionId, 'idempotency-key': key }),
        book(payload, { 'x-session-id': sessionId, 'idempotency-key': key }),
      ]);

      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 201]);
      expect(a.body.id).toBe(b.body.id);
      expect(a.body.pnrCode).toBe(b.body.pnrCode);
      expect(await bookingCount(flight.id)).toBe(1);
    });

    it('2 simultaneous POSTs with the same idempotency-key on different flights resolve via UNIQUE(idempotency_key)', async () => {
      const firstFlight = await newFlight();
      const secondFlight = await newFlight();
      const sessionId = randomUUID();
      const key = randomUUID();
      await lock(firstFlight.flight.id, firstFlight.seats[0].id, sessionId);
      await lock(secondFlight.flight.id, secondFlight.seats[0].id, sessionId);

      const [a, b] = await Promise.all([
        book(body(firstFlight.flight.id, [firstFlight.seats[0].id]), {
          'x-session-id': sessionId,
          'idempotency-key': key,
        }),
        book(body(secondFlight.flight.id, [secondFlight.seats[0].id]), {
          'x-session-id': sessionId,
          'idempotency-key': key,
        }),
      ]);

      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 201]);
      expect(a.body.pnrCode).toBe(b.body.pnrCode);
      const [{ count }] = await db.query(
        `SELECT count(*)::int AS count FROM bookings WHERE idempotency_key = $1`,
        [key],
      );
      expect(count).toBe(1);
    });

    it('answers 409 when the same idempotency-key is reused by another session', async () => {
      const { flight, seats } = await newFlight();
      const owner = randomUUID();
      const intruder = randomUUID();
      const key = randomUUID();
      await lock(flight.id, seats[0].id, owner);
      await book(body(flight.id, [seats[0].id]), {
        'x-session-id': owner,
        'idempotency-key': key,
      }).expect(201);

      const res = await book(body(flight.id, [seats[0].id]), {
        'x-session-id': intruder,
        'idempotency-key': key,
      }).expect(409);

      expect((res.body as ApiErrorResponse).statusCode).toBe(409);
      expect(await bookingCount(flight.id)).toBe(1);
    });

    it('maps UNIQUE(seat_id) collision to 409 Conflict without leaving orphan rows', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lock(flight.id, seats[0].id, sessionId);

      // Simulate a race where booking_items already has the seat while seats.status is still AVAILABLE.
      const [{ id: existingBookingId }] = await db.query(
        `INSERT INTO bookings (pnr_code, flight_id, idempotency_key, session_hash, contact_email,
          seats_subtotal_cop, baggage_total_cop, total_amount_cop, card_brand, card_last4)
         VALUES ('RCE234', $1, $2, $3, 'race@example.com', 360000, 0, 360000, 'VISA', '4242')
         RETURNING id`,
        [flight.id, randomUUID(), 'b'.repeat(64)],
      );
      await db.query(
        `INSERT INTO booking_items (booking_id, seat_id, passenger_full_name, passenger_document,
          seat_price_cop, extra_baggage_count, baggage_fee_cop)
         VALUES ($1, $2, 'Race Winner', 'CC99999', 360000, 0, 0)`,
        [existingBookingId, seats[0].id],
      );

      const res = await book(body(flight.id, [seats[0].id]), {
        'x-session-id': sessionId,
        'idempotency-key': randomUUID(),
      }).expect(409);

      expect((res.body as ApiErrorResponse).errors).toEqual([
        { field: 'seatIds', message: seats[0].seatNumber },
      ]);
      expect(await bookingCount(flight.id)).toBe(1);
    });

    it('under two sessions racing past Redis verification, exactly 1 books and the other gets 409', async () => {
      const { flight, seats } = await newFlight();
      const sessionA = randomUUID();
      const sessionB = randomUUID();
      await lock(flight.id, seats[0].id, sessionA);
      const seatLocks = app.get<SeatLockPort>(SEAT_LOCK_PORT);
      const verifySpy = jest.spyOn(seatLocks, 'verifyOwnership').mockResolvedValue([]);

      try {
        const [a, b] = await Promise.all([
          book(body(flight.id, [seats[0].id]), {
            'x-session-id': sessionA,
            'idempotency-key': randomUUID(),
          }),
          book(body(flight.id, [seats[0].id]), {
            'x-session-id': sessionB,
            'idempotency-key': randomUUID(),
          }),
        ]);
        expect([a.status, b.status].sort((x, y) => x - y)).toEqual([201, 409]);
        expect(await bookingCount(flight.id)).toBe(1);
      } finally {
        verifySpy.mockRestore();
      }
    });

    it.each([FlightStatus.CANCELLED, FlightStatus.SOLD_OUT])(
      'answers 409 without mutating the DB when the flight is %s',
      async (status) => {
        const { flight, seats } = await newFlight();
        const sessionId = randomUUID();
        await lock(flight.id, seats[0].id, sessionId);
        await db.getRepository(Flight).update(flight.id, { status });

        await book(body(flight.id, [seats[0].id]), {
          'x-session-id': sessionId,
          'idempotency-key': randomUUID(),
        }).expect(409);

        expect(await bookingCount(flight.id)).toBe(0);
        expect((await seatRows([seats[0].id]))[0].status).toBe(SeatStatus.AVAILABLE);
      },
    );

    it('keeps the booking (201) and logs a warn without secrets when post-commit Redis cleanup fails', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lock(flight.id, seats[0].id, sessionId);
      const seatLocks = app.get<SeatLockPort>(SEAT_LOCK_PORT);
      const releaseSpy = jest
        .spyOn(seatLocks, 'releaseBookedLocks')
        .mockRejectedValueOnce(new SeatLockUnavailableError(new Error('connect ECONNREFUSED')));
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      try {
        const res = await book(body(flight.id, [seats[0].id]), {
          'x-session-id': sessionId,
          'idempotency-key': randomUUID(),
        }).expect(201);

        expect(res.body.status).toBe(BookingStatus.CONFIRMED);
        expect((await seatRows([seats[0].id]))[0].status).toBe(SeatStatus.BOOKED);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const logged = JSON.stringify(warnSpy.mock.calls);
        expect(logged).not.toContain(sessionId);
        expect(logged).not.toContain(CARD_NUMBER);
        expect(logged).not.toContain(CVV);
        expect(logged).not.toContain(DOCUMENT);
      } finally {
        releaseSpy.mockRestore();
        warnSpy.mockRestore();
      }
    });
  });
});
