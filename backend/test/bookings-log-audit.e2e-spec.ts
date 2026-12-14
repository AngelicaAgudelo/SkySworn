import { randomUUID } from 'node:crypto';
import type { INestApplication, LoggerService } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import { FlightStatus, type CreateBookingRequest } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { Flight } from '../src/flights/flight.entity';
import { SEAT_LOCK_PORT, type SeatLockPort } from '../src/seats/ports/seat-lock.port';
import { SeatLockUnavailableError } from '../src/seats/seat-lock.errors';
import { EXPIRATIONS_KEY, HOLDERS_KEY } from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'BLA';
const DESTINATION = 'BLB';
const CARD_DIGITS = '4242424242424242';
const CARD_SPACED = '4242 4242 4242 4242';
const CVV = '987';
const DOCUMENT = 'CC1029384756';

describe('Bookings log and response audit — zero sensitive data (A7, e2e)', () => {
  const logs: string[] = [];
  const spyLogger: LoggerService = {
    log: (...args: unknown[]) => logs.push(JSON.stringify(args)),
    error: (...args: unknown[]) => logs.push(JSON.stringify(args)),
    warn: (...args: unknown[]) => logs.push(JSON.stringify(args)),
    debug: (...args: unknown[]) => logs.push(JSON.stringify(args)),
    verbose: (...args: unknown[]) => logs.push(JSON.stringify(args)),
  };

  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  const day = addDaysUtc(todayUtc(), 5);
  const flightIds: string[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: spyLogger });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
  });

  afterAll(async () => {
    try {
      await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    } finally {
      await app.close();
    }
  });

  function payload(
    flightId: string,
    seatId: string,
    cardNumber = CARD_DIGITS,
  ): CreateBookingRequest {
    return {
      flightId,
      contactEmail: 'audit@example.com',
      passengers: [
        { seatId, fullName: 'Ana Pérez', documentNumber: DOCUMENT, extraBaggageCount: 1 },
      ],
      payment: { cardHolder: 'Ana Pérez', cardNumber, expiry: '12/99', cvv: CVV },
    };
  }

  it('never logs or returns cardNumber, cvv, documentNumber or raw sessionId across all outcomes', async () => {
    const flight = await insertFlight(db, {
      flightNumber: 'BL-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T11:00:00Z`,
      seats: 4,
    });
    flightIds.push(flight.id);
    const seats = await db.getRepository(Seat).find({
      where: { flightId: flight.id },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    const sessionA = randomUUID();
    const sessionB = randomUUID();
    const key = randomUUID();
    const responses: string[] = [];

    await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seats[0].id}/lock`)
      .send({ sessionId: sessionA })
      .expect(200);

    // 201 Created + 200 idempotent replay + 409 idempotency conflict
    const r201 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', key)
      .send(payload(flight.id, seats[0].id, CARD_SPACED))
      .expect(201);
    responses.push(r201.text);

    const r200 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', key)
      .send(payload(flight.id, seats[0].id))
      .expect(200);
    responses.push(r200.text);

    const r409Idemp = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionB)
      .set('idempotency-key', key)
      .send(payload(flight.id, seats[0].id))
      .expect(409);
    responses.push(r409Idemp.text);

    // 400 validation + 404 unknown flight + 409 lost lock
    const r400 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[1].id, '4111111111111112'))
      .expect(400);
    responses.push(r400.text);

    const r404 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(randomUUID(), seats[1].id))
      .expect(404);
    responses.push(r404.text);

    const r409Lost = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[1].id))
      .expect(409);
    responses.push(r409Lost.text);

    // 201 with post-commit Redis cleanup failure
    await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seats[1].id}/lock`)
      .send({ sessionId: sessionA })
      .expect(200);
    const seatLocks = app.get<SeatLockPort>(SEAT_LOCK_PORT);
    jest
      .spyOn(seatLocks, 'releaseBookedLocks')
      .mockRejectedValueOnce(new SeatLockUnavailableError(new Error('connect ECONNREFUSED')));
    const rCleanupFail = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[1].id))
      .expect(201);
    responses.push(rCleanupFail.text);

    // 409 cancelled flight
    await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seats[2].id}/lock`)
      .send({ sessionId: sessionA })
      .expect(200);
    await db.getRepository(Flight).update(flight.id, { status: FlightStatus.CANCELLED });
    const r409Cancelled = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[2].id))
      .expect(409);
    responses.push(r409Cancelled.text);

    // Clean up test Redis keys before disconnecting Redis for the 503 check.
    const keys = await redis.keys(`*${flight.id}*`);
    if (keys.length > 0) await redis.del(...keys);
    const members = (await redis.zrange(EXPIRATIONS_KEY, 0, -1)).filter((m) =>
      m.startsWith(`${flight.id}:`),
    );
    if (members.length > 0) {
      await redis.zrem(EXPIRATIONS_KEY, ...members);
      await redis.hdel(HOLDERS_KEY, ...members);
    }

    // 503 Redis disconnected
    await db.getRepository(Flight).update(flight.id, { status: FlightStatus.SCHEDULED });
    redis.disconnect();
    const r503 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionA)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[2].id))
      .expect(503);
    responses.push(r503.text);

    const combinedLogs = logs.join('\n');
    const combinedResponses = responses.join('\n');
    for (const secret of [CARD_DIGITS, CARD_SPACED, CVV, DOCUMENT, sessionA, sessionB]) {
      expect(combinedLogs).not.toContain(secret);
      expect(combinedResponses).not.toContain(secret);
    }
  });
});
