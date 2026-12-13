import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import { FlightStatus, hashSessionId, SeatStatus, type FlightSeatMapDTO } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import { lockKey } from '../src/seats/seat-lock.keys';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'SMA';
const DESTINATION = 'SMB';
const day = addDaysUtc(todayUtc(), 2);

async function seatId(db: DataSource, flight: Flight, seatNumber: string): Promise<string> {
  const found = await db.getRepository(Seat).findOneByOrFail({ flightId: flight.id, seatNumber });
  return found.id;
}

describe('GET /api/flights/:flightId/seats (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  let flight: Flight;
  const keys: string[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    flight = await insertFlight(db, {
      flightNumber: 'SM-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T15:30:00Z`,
      basePrice: 250_000,
      status: FlightStatus.DELAYED,
      bookedSeats: 2,
    });
  });

  afterAll(async () => {
    if (keys.length > 0) await redis.del(...keys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function lock(seatNumber: string, sessionId: string, ttlMs: number, expiresInMs = ttlMs) {
    const key = lockKey(flight.id, await seatId(db, flight, seatNumber));
    const expiresAt = new Date(Date.now() + expiresInMs).toISOString();
    await redis.set(key, JSON.stringify({ sessionId, expiresAt }), 'PX', ttlMs);
    keys.push(key);
    return expiresAt;
  }

  it('returns the flight summary and its 120 seats ordered by row and column', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/flights/${flight.id}/seats`)
      .expect(200);
    const body = res.body as FlightSeatMapDTO;

    expect(Object.keys(body).sort()).toEqual(
      [
        'basePrice',
        'departureTime',
        'destination',
        'extraBaggageFeeCop',
        'flightId',
        'flightNumber',
        'origin',
        'seats',
        'status',
      ].sort(),
    );
    expect(body).toMatchObject({
      flightId: flight.id,
      flightNumber: 'SM-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T15:30:00.000Z`,
      basePrice: 250_000,
      status: FlightStatus.DELAYED,
      // Default EXTRA_BAGGAGE_FEE_COP (HU3 Q4).
      extraBaggageFeeCop: 120_000,
    });
    expect(body.seats).toHaveLength(120);
    const order = body.seats.map((s) => [s.rowNumber, s.columnLetter]);
    const sorted = [...order].sort((a, b) =>
      a[0] === b[0] ? String(a[1]).localeCompare(String(b[1])) : Number(a[0]) - Number(b[0]),
    );
    expect(order).toEqual(sorted);
    expect(body.seats.slice(0, 7).map((s) => s.seatNumber)).toEqual([
      '1A',
      '1B',
      '1C',
      '1D',
      '1E',
      '1F',
      '2A',
    ]);
    expect(Object.keys(body.seats[0]).sort()).toEqual(
      [
        'columnLetter',
        'flightId',
        'id',
        'lockExpiresAt',
        'lockedBy',
        'priceModifier',
        'rowNumber',
        'seatClass',
        'seatNumber',
        'status',
      ].sort(),
    );
  });

  it('composes the effective status: BOOKED, LOCKED (hashed holder) and AVAILABLE', async () => {
    const sessionId = randomUUID();
    const expiresAt = await lock('5C', sessionId, 60_000);
    await lock('1A', randomUUID(), 60_000);
    await lock('6D', randomUUID(), 60_000, -1_000);

    const res = await request(app.getHttpServer())
      .get(`/api/flights/${flight.id}/seats`)
      .expect(200);
    const seats = new Map((res.body as FlightSeatMapDTO).seats.map((s) => [s.seatNumber, s]));

    expect(seats.get('1A')).toMatchObject({ status: SeatStatus.BOOKED, lockedBy: null });
    expect(seats.get('1B')).toMatchObject({ status: SeatStatus.BOOKED });
    expect(seats.get('5C')).toMatchObject({
      status: SeatStatus.LOCKED,
      lockedBy: await hashSessionId(sessionId),
      lockExpiresAt: expiresAt,
    });
    expect(seats.get('6D')).toMatchObject({ status: SeatStatus.AVAILABLE, lockedBy: null });
    expect(seats.get('1C')).toMatchObject({
      status: SeatStatus.AVAILABLE,
      lockedBy: null,
      lockExpiresAt: null,
    });
    expect(res.text).not.toContain(sessionId);
  });

  it('rejects a flightId that is not a UUID v4 with 400', async () => {
    const res = await request(app.getHttpServer()).get('/api/flights/not-a-uuid/seats').expect(400);
    expect(res.body).toMatchObject({
      statusCode: 400,
      errors: [{ field: 'flightId', message: 'Debe ser un UUID v4' }],
    });
  });

  it('answers 404 for a flight that does not exist', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/flights/${randomUUID()}/seats`)
      .expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, message: 'Vuelo no encontrado' });
  });
});

describe('GET /api/flights/:flightId/seats with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let flight: Flight;
  const origin = 'SMC';
  const destination = 'SMD';

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [origin, destination]);
    flight = await insertFlight(db, {
      flightNumber: 'SM-2',
      origin,
      destination,
      departureTime: `${day}T10:15:00Z`,
    });
    getRedis(app).disconnect();
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [origin, destination]);
    await app.close();
  });

  it('answers 503 with a controlled message and no internal details', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/flights/${flight.id}/seats`)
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
