import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import {
  FlightStatus,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type FlightSeatMapDTO,
  type SeatDTO,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { Flight } from '../src/flights/flight.entity';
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

const ORIGIN = 'SRA';
const DESTINATION = 'SRB';
const day = addDaysUtc(todayUtc(), 2);

describe('DELETE /api/flights/:flightId/seats/:seatId/lock (e2e)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let db: DataSource;
  let redis: Redis;
  let flightNumber = 0;
  const flights: Flight[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    // A listening server: the race cases need real parallel HTTP connections.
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

  async function newFlight() {
    flightNumber += 1;
    const flight = await insertFlight(db, {
      flightNumber: `SR-${flightNumber}`,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T09:${String(flightNumber).padStart(2, '0')}:00Z`,
    });
    flights.push(flight);
    const seats = await db
      .getRepository(Seat)
      .find({ where: { flightId: flight.id }, order: { rowNumber: 'ASC', columnLetter: 'ASC' } });
    return { flight, seats };
  }

  function lock(flightId: string, seatId: string, sessionId: string) {
    return request(baseUrl)
      .post(`/api/flights/${flightId}/seats/${seatId}/lock`)
      .send({ sessionId });
  }

  function release(flightId: string, seatId: string, sessionId?: string) {
    const req = request(baseUrl).delete(`/api/flights/${flightId}/seats/${seatId}/lock`);
    return sessionId === undefined ? req : req.set('x-session-id', sessionId);
  }

  async function mapSeat(flightId: string, seatId: string): Promise<SeatDTO | undefined> {
    const res = await request(baseUrl).get(`/api/flights/${flightId}/seats`).expect(200);
    return (res.body as FlightSeatMapDTO).seats.find((s) => s.id === seatId);
  }

  async function expectIndexesWithout(flightId: string, seatId: string, sessionId: string) {
    expect(await redis.exists(lockKey(flightId, seatId))).toBe(0);
    expect(await redis.sismember(sessionLocksKey(flightId, sessionId), seatId)).toBe(0);
    expect(await redis.zscore(EXPIRATIONS_KEY, expirationMember(flightId, seatId))).toBeNull();
  }

  function collectReleased() {
    const received: SeatReleasedPayload[] = [];
    const events = app.get(EventEmitter2);
    const listener = (payload: SeatReleasedPayload) => received.push(payload);
    events.on(SEAT_RELEASED, listener);
    return { received, stop: () => events.off(SEAT_RELEASED, listener) };
  }

  it('the owner gets 200, the seat is AVAILABLE again and every index is clean', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    const [target, kept] = [seats[4], seats[5]];
    await lock(flight.id, target.id, sessionId).expect(200);
    await lock(flight.id, kept.id, sessionId).expect(200);

    const res = await release(flight.id, target.id, sessionId).expect(200);

    expect(res.body).toEqual({ flightId: flight.id, seatId: target.id, status: 'AVAILABLE' });
    expect(await mapSeat(flight.id, target.id)).toMatchObject({
      status: SeatStatus.AVAILABLE,
      lockedBy: null,
      lockExpiresAt: null,
    });
    await expectIndexesWithout(flight.id, target.id, sessionId);
    expect(await redis.smembers(sessionLocksKey(flight.id, sessionId))).toEqual([kept.id]);
    expect(await mapSeat(flight.id, kept.id)).toMatchObject({ status: SeatStatus.LOCKED });
  });

  it('emits seat.released (MANUAL) once; a second DELETE answers 404 without an event', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    await lock(flight.id, seats[0].id, sessionId).expect(200);
    const events = collectReleased();
    try {
      await release(flight.id, seats[0].id, sessionId).expect(200);
      await release(flight.id, seats[0].id, sessionId).expect(404);

      expect(events.received).toEqual([
        { flightId: flight.id, seatId: seats[0].id, reason: SeatReleaseReason.MANUAL },
      ]);
    } finally {
      events.stop();
    }
  });

  it('another session gets 403 and the lock stays intact', async () => {
    const { flight, seats } = await newFlight();
    const owner = randomUUID();
    const target = seats[2];
    await lock(flight.id, target.id, owner).expect(200);
    const before = await mapSeat(flight.id, target.id);
    const value = await redis.get(lockKey(flight.id, target.id));
    const events = collectReleased();
    try {
      const res = await release(flight.id, target.id, randomUUID()).expect(403);

      expect(res.body).toMatchObject({
        statusCode: 403,
        message: 'Este asiento está seleccionado por otro pasajero',
      });
      expect(res.text).not.toContain(owner);
      expect(await redis.get(lockKey(flight.id, target.id))).toBe(value);
      expect(await redis.smembers(sessionLocksKey(flight.id, owner))).toEqual([target.id]);
      expect(
        await redis.zscore(EXPIRATIONS_KEY, expirationMember(flight.id, target.id)),
      ).not.toBeNull();
      expect(await mapSeat(flight.id, target.id)).toEqual(before);
      expect(events.received).toEqual([]);
    } finally {
      events.stop();
    }
  });

  it('a lock can be released on a flight cancelled after it was taken', async () => {
    const { flight, seats } = await newFlight();
    const sessionId = randomUUID();
    await lock(flight.id, seats[1].id, sessionId).expect(200);
    await db.getRepository(Flight).update(flight.id, { status: FlightStatus.CANCELLED });

    await release(flight.id, seats[1].id, sessionId).expect(200);
    await expectIndexesWithout(flight.id, seats[1].id, sessionId);
  });

  describe('404: no active lock', () => {
    it('a seat that was never locked', async () => {
      const { flight, seats } = await newFlight();

      const res = await release(flight.id, seats[3].id, randomUUID()).expect(404);
      expect(res.body).toMatchObject({
        statusCode: 404,
        message: 'Este asiento ya no está seleccionado',
      });
    });

    it('a seat of another flight (crossed route parameters) leaves its lock intact', async () => {
      const [a, b] = [await newFlight(), await newFlight()];
      const sessionId = randomUUID();
      await lock(a.flight.id, a.seats[0].id, sessionId).expect(200);

      await release(b.flight.id, a.seats[0].id, sessionId).expect(404);

      expect(await redis.exists(lockKey(a.flight.id, a.seats[0].id))).toBe(1);
    });

    it('an unknown flight or seat', async () => {
      const { flight, seats } = await newFlight();
      await release(randomUUID(), seats[0].id, randomUUID()).expect(404);
      await release(flight.id, randomUUID(), randomUUID()).expect(404);
    });
  });

  describe('input validation', () => {
    const fieldError = (field: string) => ({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Parámetros inválidos',
      errors: [{ field, message: 'Debe ser un UUID v4' }],
    });

    it('a missing x-session-id answers 400', async () => {
      const { flight, seats } = await newFlight();
      const res = await release(flight.id, seats[0].id).expect(400);
      expect(res.body).toEqual(fieldError('x-session-id'));
    });

    it.each([['not-a-uuid'], ['a8098c1a-f86e-11da-bd1a-00112444be1e']])(
      'x-session-id=%p answers 400 and leaves the lock intact',
      async (header) => {
        const { flight, seats } = await newFlight();
        await lock(flight.id, seats[0].id, randomUUID()).expect(200);

        const res = await release(flight.id, seats[0].id, header).expect(400);

        expect(res.body).toEqual(fieldError('x-session-id'));
        expect(await redis.exists(lockKey(flight.id, seats[0].id))).toBe(1);
      },
    );

    it.each([
      ['flightId', 'abc', randomUUID()],
      ['seatId', randomUUID(), 'abc'],
    ])('an invalid %s answers 400', async (field, flightId, seatId) => {
      const res = await release(flightId, seatId, randomUUID()).expect(400);
      expect(res.body).toEqual(fieldError(field));
    });
  });

  describe('races against real Redis', () => {
    it('owner DELETE in parallel with another session POST never leaves orphan index members', async () => {
      const { flight, seats } = await newFlight();
      const rounds = seats.slice(20, 40);

      for (const seat of rounds) {
        const [owner, other] = [randomUUID(), randomUUID()];
        await lock(flight.id, seat.id, owner).expect(200);

        const [released, locked] = await Promise.all([
          release(flight.id, seat.id, owner),
          lock(flight.id, seat.id, other),
        ]);

        expect(released.status).toBe(200);
        expect([200, 409]).toContain(locked.status);
        expect(await redis.sismember(sessionLocksKey(flight.id, owner), seat.id)).toBe(0);
        const score = await redis.zscore(EXPIRATIONS_KEY, expirationMember(flight.id, seat.id));
        if (locked.status === 200) {
          const stored = JSON.parse((await redis.get(lockKey(flight.id, seat.id))) as string) as {
            sessionId: string;
          };
          expect(stored.sessionId).toBe(other);
          expect(await redis.smembers(sessionLocksKey(flight.id, other))).toEqual([seat.id]);
          expect(Number(score)).toBe(Date.parse((locked.body as SeatDTO).lockExpiresAt as string));
        } else {
          await expectIndexesWithout(flight.id, seat.id, other);
        }
      }
    });

    it('two simultaneous DELETE of the owner: exactly one 200, one 404 and one event', async () => {
      const { flight, seats } = await newFlight();
      const sessionId = randomUUID();
      await lock(flight.id, seats[9].id, sessionId).expect(200);
      const events = collectReleased();
      try {
        const responses = await Promise.all([
          release(flight.id, seats[9].id, sessionId),
          release(flight.id, seats[9].id, sessionId),
        ]);

        expect(responses.map((r) => r.status).sort()).toEqual([200, 404]);
        expect(events.received).toHaveLength(1);
        await expectIndexesWithout(flight.id, seats[9].id, sessionId);
      } finally {
        events.stop();
      }
    });
  });
});

describe('DELETE /api/flights/:flightId/seats/:seatId/lock with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let flight: Flight;
  let seatId: string;
  const origin = 'SRC';
  const destination = 'SRD';

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [origin, destination]);
    flight = await insertFlight(db, {
      flightNumber: 'SR-RD',
      origin,
      destination,
      departureTime: `${day}T10:45:00Z`,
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
      .delete(`/api/flights/${flight.id}/seats/${seatId}/lock`)
      .set('x-session-id', randomUUID())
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
