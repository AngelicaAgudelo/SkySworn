import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import {
  FlightStatus,
  hashSessionId,
  SEAT_LOCKED,
  SeatStatus,
  type SeatDTO,
  type SeatLockedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import {
  EXPIRATIONS_KEY,
  expirationMember,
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

const ORIGIN = 'SLA';
const DESTINATION = 'SLB';
const day = addDaysUtc(todayUtc(), 2);

describe('POST /api/flights/:flightId/seats/:seatId/lock (e2e)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let db: DataSource;
  let redis: Redis;
  let flightNumber = 0;
  const flights: Flight[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    // A listening server: the concurrency cases need real parallel HTTP connections.
    await app.listen(0);
    baseUrl = await app.getUrl();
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
      if (members.length > 0) await redis.zrem(EXPIRATIONS_KEY, ...members);
    }
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function newFlight(overrides: { status?: FlightStatus; bookedSeats?: number } = {}) {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `SL-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T08:${String(flightNumber).padStart(2, '0')}:00Z`,
      ...overrides,
    });
    flights.push(flight);
    const seats = await db
      .getRepository(Seat)
      .find({ where: { flightId: flight.id }, order: { rowNumber: 'ASC', columnLetter: 'ASC' } });
    return { flight, seats };
  }

  function lock(flightId: string, seatId: string, body: object) {
    return request(baseUrl).post(`/api/flights/${flightId}/seats/${seatId}/lock`).send(body);
  }

  it('answers 200 (not 201) with the seat LOCKED by the hashed session', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();

    const res = await lock(flight.id, seats[7].id, { sessionId, maxSeats: 2 }).expect(200);
    const seat = res.body as SeatDTO;

    expect(seat).toMatchObject({
      id: seats[7].id,
      flightId: flight.id,
      seatNumber: seats[7].seatNumber,
      status: SeatStatus.LOCKED,
      lockedBy: await hashSessionId(sessionId),
    });
    expect(res.text).not.toContain(sessionId);
    const ttl = await redis.ttl(lockKey(flight.id, seats[7].id));
    expect(ttl).toBeGreaterThan(290);
    expect(ttl).toBeLessThanOrEqual(300);

    const map = await request(baseUrl).get(`/api/flights/${flight.id}/seats`).expect(200);
    const fromMap = (map.body as { seats: SeatDTO[] }).seats.find((s) => s.id === seats[7].id);
    expect(fromMap).toEqual(seat);
  });

  it('emits seat.locked on the internal bus once per new lock', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    const received: SeatLockedPayload[] = [];
    const events = app.get(EventEmitter2);
    const listener = (payload: SeatLockedPayload) => received.push(payload);
    events.on(SEAT_LOCKED, listener);
    try {
      const res = await lock(flight.id, seats[0].id, { sessionId }).expect(200);
      await lock(flight.id, seats[0].id, { sessionId }).expect(200);

      expect(received).toEqual([
        {
          flightId: flight.id,
          seatId: seats[0].id,
          lockedBy: await hashSessionId(sessionId),
          lockExpiresAt: (res.body as SeatDTO).lockExpiresAt,
        },
      ]);
    } finally {
      events.off(SEAT_LOCKED, listener);
    }
  });

  describe('concurrency against real Redis', () => {
    it('10 simultaneous sessions on the same seat: exactly one 200 and nine 409', async () => {
      const { flight, seats } = await newFlight();
      const target = seats[10];
      const sessions = Array.from({ length: 10 }, () => randomUUID());

      const responses = await Promise.all(
        sessions.map((sessionId) => lock(flight.id, target.id, { sessionId })),
      );

      const statuses = responses.map((r) => r.status).sort();
      expect(statuses).toEqual([200, ...Array<number>(9).fill(409)]);
      const winner = sessions[responses.findIndex((r) => r.status === 200)];
      const stored = JSON.parse((await redis.get(lockKey(flight.id, target.id))) as string) as {
        sessionId: string;
      };
      expect(stored.sessionId).toBe(winner);
      for (const sessionId of sessions.filter((s) => s !== winner)) {
        expect(await redis.exists(sessionLocksKey(flight.id, sessionId))).toBe(0);
      }
    });

    it('6 simultaneous requests of one session with maxSeats=2: exactly two 200', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();

      const responses = await Promise.all(
        seats.slice(0, 6).map((seat) => lock(flight.id, seat.id, { sessionId, maxSeats: 2 })),
      );

      expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 409, 409, 409, 409]);
      expect(await redis.scard(sessionLocksKey(flight.id, sessionId))).toBe(2);
    });
  });

  describe('seat cap per session and flight', () => {
    it('with maxSeats=N the seat N+1 gets 409 and is not locked', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      for (const seat of seats.slice(0, 3)) {
        await lock(flight.id, seat.id, { sessionId, maxSeats: 3 }).expect(200);
      }

      const res = await lock(flight.id, seats[3].id, { sessionId, maxSeats: 3 }).expect(409);

      expect(res.body).toMatchObject({
        statusCode: 409,
        message: 'Ya seleccionaste el máximo de 3 asientos para este vuelo',
      });
      expect(await redis.exists(lockKey(flight.id, seats[3].id))).toBe(0);
    });

    it.each([[undefined], [6]])('with maxSeats=%p the 7th seat gets 409', async (maxSeats) => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      for (const seat of seats.slice(0, 6)) {
        await lock(flight.id, seat.id, { sessionId, maxSeats }).expect(200);
      }

      await lock(flight.id, seats[6].id, { sessionId, maxSeats }).expect(409);
      expect(await redis.scard(sessionLocksKey(flight.id, sessionId))).toBe(6);
    });

    it('rejects maxSeats=99 with 400 instead of trusting it', async () => {
      const { flight, seats } = await newFlight();
      const res = await lock(flight.id, seats[0].id, {
        sessionId: randomUUID(),
        maxSeats: 99,
      }).expect(400);
      expect(res.body).toMatchObject({ errors: [{ field: 'maxSeats' }] });
    });

    it('counts the cap per flight: the same session can hold seats on another flight', async () => {
      const first = await newFlight();
      const second = await newFlight();
      const sessionId = randomUUID();
      await lock(first.flight.id, first.seats[0].id, { sessionId, maxSeats: 1 }).expect(200);

      await lock(second.flight.id, second.seats[0].id, { sessionId, maxSeats: 1 }).expect(200);
    });
  });

  it('locking an own seat again returns the same lockExpiresAt (Q9)', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    const first = await lock(flight.id, seats[0].id, { sessionId }).expect(200);
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const again = await lock(flight.id, seats[0].id, { sessionId }).expect(200);

    expect(again.body).toEqual(first.body);
    expect(await redis.scard(sessionLocksKey(flight.id, sessionId))).toBe(1);
    const score = await redis.zscore(EXPIRATIONS_KEY, expirationMember(flight.id, seats[0].id));
    expect(Number(score)).toBe(Date.parse((first.body as SeatDTO).lockExpiresAt as string));
  });

  describe('business rules', () => {
    it.each([FlightStatus.CANCELLED, FlightStatus.SOLD_OUT])(
      'a %s flight answers 409',
      async (status) => {
        const { flight, seats } = await newFlight({ status });
        const res = await lock(flight.id, seats[0].id, { sessionId: randomUUID() }).expect(409);
        expect(res.body).toMatchObject({
          statusCode: 409,
          error: 'Conflict',
          message: 'El vuelo no admite selección de asientos',
        });
        expect(await redis.exists(lockKey(flight.id, seats[0].id))).toBe(0);
      },
    );

    it('a DELAYED flight accepts locks', async () => {
      const { flight, seats } = await newFlight({ status: FlightStatus.DELAYED });
      await lock(flight.id, seats[0].id, { sessionId: randomUUID() }).expect(200);
    });

    it('a BOOKED seat answers 409', async () => {
      const { flight, seats } = await newFlight({ bookedSeats: 1 });
      const res = await lock(flight.id, seats[0].id, { sessionId: randomUUID() }).expect(409);
      expect(res.body).toMatchObject({ message: 'El asiento ya está reservado' });
    });

    it('a seat of another flight answers 404 (crossed route parameters)', async () => {
      const { flight } = await newFlight();
      const other = await newFlight();
      const res = await lock(flight.id, other.seats[0].id, { sessionId: randomUUID() }).expect(404);
      expect(res.body).toMatchObject({ statusCode: 404, message: 'Asiento no encontrado' });
      expect(await redis.exists(lockKey(flight.id, other.seats[0].id))).toBe(0);
    });

    it('an unknown flight answers 404', async () => {
      const res = await lock(randomUUID(), randomUUID(), { sessionId: randomUUID() }).expect(404);
      expect(res.body).toMatchObject({ message: 'Vuelo no encontrado' });
    });
  });

  describe('input validation', () => {
    it.each([
      ['flightId', 'not-a-uuid', randomUUID()],
      ['seatId', randomUUID(), 'not-a-uuid'],
    ])('a %s that is not a UUID v4 answers 400', async (field, flightId, seatId) => {
      const res = await lock(flightId, seatId, { sessionId: randomUUID() }).expect(400);
      expect(res.body).toMatchObject({ errors: [{ field, message: 'Debe ser un UUID v4' }] });
    });

    it('a sessionId that is not a UUID v4 answers 400', async () => {
      const { flight, seats } = await newFlight();
      const res = await lock(flight.id, seats[0].id, { sessionId: 'abc' }).expect(400);
      expect(res.body).toMatchObject({ errors: [{ field: 'sessionId' }] });
    });

    it('extra properties answer 400', async () => {
      const { flight, seats } = await newFlight();
      const res = await lock(flight.id, seats[0].id, {
        sessionId: randomUUID(),
        status: 'BOOKED',
      }).expect(400);
      expect(res.body).toMatchObject({
        errors: [{ field: 'status', message: 'Campo no permitido' }],
      });
    });
  });
});

describe('POST /api/flights/:flightId/seats/:seatId/lock with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let flight: Flight;
  let seatId: string;
  const origin = 'SLC';
  const destination = 'SLD';

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [origin, destination]);
    flight = await insertFlight(db, {
      flightNumber: 'SL-RD',
      origin,
      destination,
      departureTime: `${day}T10:15:00Z`,
    });
    seatId = (await db.getRepository(Seat).findOneByOrFail({ flightId: flight.id })).id;
    getRedis(app).disconnect();
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [origin, destination]);
    await app.close();
  });

  it('fails closed with 503, a controlled message and no internal details', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seatId}/lock`)
      .send({ sessionId: randomUUID() })
      .expect(503);
    expect(res.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
      errors: [],
    });
    expect(res.text).not.toMatch(/stack|ECONNREFUSED|Connection is closed|redis/i);
  });
});
