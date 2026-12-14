import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import {
  FlightStatus,
  SeatClass,
  SeatStatus,
  type FlightOccupancyMetricsDTO,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
  putSeatLock,
} from './support/flights.fixtures';

const ORIGIN = 'MTA';
const DESTINATION = 'MTB';
const day = addDaysUtc(todayUtc(), 3);

describe('GET /api/flights/:flightId/metrics (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  let flight: Flight;
  const seatIds = new Map<string, string>();
  const keys: string[] = [];
  const lockSession = randomUUID();
  const orphanSession = randomUUID();
  const apiSession = randomUUID();

  const metrics = (flightId = flight.id) =>
    request(app.getHttpServer()).get(`/api/flights/${flightId}/metrics`);

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);

    // 4 rows × 6 seats: rows 1-2 BUSINESS (12), rows 3-4 ECONOMY (12).
    flight = await insertFlight(db, {
      flightNumber: 'MT-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T14:00:00Z`,
      durationMinutes: 55,
      status: FlightStatus.DELAYED,
      seats: 24,
      businessRows: 2,
    });
    for (const seat of await db.getRepository(Seat).findBy({ flightId: flight.id })) {
      seatIds.set(seat.seatNumber, seat.id);
    }
    const booked = ['1A', '1B', '3A'].map((n) => seatIds.get(n) as string);
    await db.getRepository(Seat).update(booked, { status: SeatStatus.BOOKED });

    const lockOn = async (seatNumber: string | null, sessionId: string) =>
      keys.push(
        await putSeatLock(redis, flight.id, {
          seatId: seatNumber === null ? undefined : seatIds.get(seatNumber),
          sessionId,
        }),
      );
    await lockOn('2A', lockSession);
    await lockOn('4A', lockSession);
    // Q11: a lock left on a BOOKED seat and a lock on a seat outside the flight.
    await lockOn('1A', orphanSession);
    await lockOn(null, orphanSession);
  });

  afterAll(async () => {
    await request(app.getHttpServer())
      .delete(`/api/flights/${flight.id}/seats/${seatIds.get('4F')}/lock`)
      .set('x-session-id', apiSession);
    if (keys.length > 0) await redis.del(...keys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  it('answers 200 with the flight, counts per cabin, rates, seats and serverTime', async () => {
    const before = Date.now();
    const res = await metrics().expect(200);
    const body = res.body as FlightOccupancyMetricsDTO;

    expect(Object.keys(body).sort()).toEqual(
      ['byCabin', 'flight', 'seats', 'serverTime', 'summary'].sort(),
    );
    expect(body.flight).toEqual({
      id: flight.id,
      flightNumber: 'MT-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T14:00:00.000Z`,
      arrivalTime: `${day}T14:55:00.000Z`,
      status: FlightStatus.DELAYED,
    });
    expect(body.summary).toEqual({
      total: 24,
      available: 19,
      locked: 2,
      booked: 3,
      occupancyRate: 12.5,
      activeDemandRate: 20.8,
    });
    expect(body.byCabin).toEqual({
      BUSINESS: { total: 12, available: 9, locked: 1, booked: 2 },
      ECONOMY: { total: 12, available: 10, locked: 1, booked: 1 },
    });
    const serverTime = Date.parse(body.serverTime);
    expect(serverTime).toBeGreaterThanOrEqual(before - 1000);
    expect(serverTime).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('lists every seat ordered by row and column, with lockExpiresAt only when LOCKED', async () => {
    const { seats } = (await metrics().expect(200)).body as FlightOccupancyMetricsDTO;

    expect(seats).toHaveLength(24);
    expect(seats.slice(0, 7).map((s) => s.seatNumber)).toEqual([
      '1A',
      '1B',
      '1C',
      '1D',
      '1E',
      '1F',
      '2A',
    ]);
    const bySeat = new Map(seats.map((s) => [s.seatNumber, s]));
    expect(bySeat.get('2A')).toEqual({
      id: seatIds.get('2A'),
      seatNumber: '2A',
      seatClass: SeatClass.BUSINESS,
      status: SeatStatus.LOCKED,
      lockExpiresAt: expect.any(String),
    });
    expect(Date.parse(bySeat.get('4A')?.lockExpiresAt ?? '')).toBeGreaterThan(Date.now());
    expect(bySeat.get('4A')).toMatchObject({
      seatClass: SeatClass.ECONOMY,
      status: SeatStatus.LOCKED,
    });
    expect(bySeat.get('3A')).toMatchObject({ status: SeatStatus.BOOKED, lockExpiresAt: null });
    for (const seat of seats) {
      expect(Object.keys(seat).sort()).toEqual(
        ['id', 'lockExpiresAt', 'seatClass', 'seatNumber', 'status'].sort(),
      );
      if (seat.status !== SeatStatus.LOCKED) expect(seat.lockExpiresAt).toBeNull();
    }
  });

  it('Q11: the orphan lock on a BOOKED seat counts as BOOKED and the unknown seat is ignored', async () => {
    const body = (await metrics().expect(200)).body as FlightOccupancyMetricsDTO;

    expect(body.seats.find((s) => s.seatNumber === '1A')).toMatchObject({
      status: SeatStatus.BOOKED,
      lockExpiresAt: null,
    });
    expect(body.seats.map((s) => s.id).sort()).toEqual([...seatIds.values()].sort());
    for (const counts of [body.summary, body.byCabin.BUSINESS, body.byCabin.ECONOMY]) {
      expect(counts.available + counts.locked + counts.booked).toBe(counts.total);
    }
  });

  it('reflects a lock taken through the real lock endpoint at once', async () => {
    await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seatIds.get('4F')}/lock`)
      .send({ sessionId: apiSession })
      .expect(200);

    const body = (await metrics().expect(200)).body as FlightOccupancyMetricsDTO;

    expect(body.summary).toMatchObject({ available: 18, locked: 3, booked: 3, total: 24 });
    expect(body.byCabin.ECONOMY).toEqual({ total: 12, available: 9, locked: 2, booked: 1 });
    expect(body.seats.find((s) => s.seatNumber === '4F')?.status).toBe(SeatStatus.LOCKED);
  });

  it('exposes no PII: no session ids, holders, hashes, emails, documents or passengers', async () => {
    const res = await metrics().expect(200);

    for (const session of [lockSession, orphanSession, apiSession]) {
      expect(res.text).not.toContain(session);
    }
    expect(res.text).not.toMatch(/sessionId|lockedBy|session|hash|email|document|passenger/i);
  });

  it.each([
    ['not a UUID', 'abc'],
    ['a v1 UUID', 'a8098c1a-f86e-11da-bd1a-00112444be1e'],
  ])('answers 400 when flightId is %s', async (_label, flightId) => {
    const res = await metrics(flightId).expect(400);

    expect(res.body).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Parámetros inválidos',
      errors: [{ field: 'flightId', message: 'Debe ser un UUID v4' }],
    });
  });

  it('answers 404 for an unknown flight', async () => {
    const res = await metrics(randomUUID()).expect(404);

    expect(res.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Vuelo no encontrado',
      errors: [],
    });
  });
});
