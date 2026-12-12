import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { seatLockKey } from '../src/seats/seat-lock.keys';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'TRA';
const DESTINATION = 'TRB';

describe('GET /api/flights — ROUND_TRIP search (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  const departure = addDaysUtc(todayUtc(), 2);
  const returning = addDaysUtc(departure, 3);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);

    // Inserted out of order to verify ORDER BY in both groups.
    const fixtures = [
      {
        key: 'outLate',
        flightNumber: 'TR-OUT-LATE',
        route: 'out',
        departureTime: `${departure}T18:00:00Z`,
      },
      {
        key: 'outEarly',
        flightNumber: 'TR-OUT-EARLY',
        route: 'out',
        departureTime: `${departure}T07:00:00Z`,
        bookedSeats: 5,
      },
      {
        key: 'backNight',
        flightNumber: 'TR-BACK-NIGHT',
        route: 'back',
        departureTime: `${returning}T23:30:00Z`,
      },
      {
        key: 'backMorning',
        flightNumber: 'TR-BACK-AM',
        route: 'back',
        departureTime: `${returning}T09:00:00Z`,
        bookedSeats: 2,
      },
      {
        key: 'backSameDay',
        flightNumber: 'TR-BACK-SAME',
        route: 'back',
        departureTime: `${departure}T21:00:00Z`,
      },
      {
        key: 'backNextDay',
        flightNumber: 'TR-BACK-NEXT',
        route: 'back',
        departureTime: `${addDaysUtc(returning, 1)}T00:30:00Z`,
      },
      {
        key: 'outOnReturnDay',
        flightNumber: 'TR-OUT-RET',
        route: 'out',
        departureTime: `${returning}T10:00:00Z`,
      },
    ];
    for (const { key, route, ...f } of fixtures) {
      const [origin, destination] = route === 'out' ? [ORIGIN, DESTINATION] : [DESTINATION, ORIGIN];
      ids[key] = (await insertFlight(db, { ...f, origin, destination })).id;
    }

    await redis.set(seatLockKey(ids.outEarly, 'seat-a'), 'session-1', 'EX', 60);
    await redis.set(seatLockKey(ids.backMorning, 'seat-b'), 'session-2', 'EX', 60);
    await redis.set(seatLockKey(ids.backMorning, 'seat-c'), 'session-3', 'EX', 60);
  });

  afterAll(async () => {
    const keys = await redis.keys('seat-lock:*');
    if (keys.length > 0) await redis.del(...keys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function search(query: Record<string, string>) {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ origin: ORIGIN, destination: DESTINATION, departureDate: departure, ...query })
      .expect(200);
    return res.body as FlightSearchResponseDTO;
  }

  const roundTrip = () => search({ tripType: 'ROUND_TRIP', returnDate: returning });

  it('returns outbound for the departure day, sorted', async () => {
    const { outbound } = await roundTrip();
    expect(outbound.map((f) => f.flightNumber)).toEqual(['TR-OUT-EARLY', 'TR-OUT-LATE']);
  });

  it('inbound holds only destination → origin flights of the return day, sorted', async () => {
    const { inbound } = await roundTrip();
    expect(inbound.map((f) => f.flightNumber)).toEqual(['TR-BACK-AM', 'TR-BACK-NIGHT']);
    for (const flight of inbound) {
      expect(flight).toMatchObject({ origin: DESTINATION, destination: ORIGIN });
      expect(flight.departureTime.startsWith(returning)).toBe(true);
    }
  });

  it('computes availableSeats in both groups (BOOKED and Redis locks)', async () => {
    const { outbound, inbound } = await roundTrip();
    const seats = (list: FlightSearchResponseDTO['outbound'], id: string) =>
      list.find((f) => f.id === id)?.availableSeats;
    expect(seats(outbound, ids.outEarly)).toBe(120 - 5 - 1);
    expect(seats(outbound, ids.outLate)).toBe(120);
    expect(seats(inbound, ids.backMorning)).toBe(120 - 2 - 2);
    expect(seats(inbound, ids.backNight)).toBe(120);
  });

  it('accepts a same-day return', async () => {
    const { outbound, inbound } = await search({ tripType: 'ROUND_TRIP', returnDate: departure });
    expect(outbound.map((f) => f.flightNumber)).toEqual(['TR-OUT-EARLY', 'TR-OUT-LATE']);
    expect(inbound.map((f) => f.flightNumber)).toEqual(['TR-BACK-SAME']);
  });

  it('returns an empty inbound when the return route has no flights that day', async () => {
    const { outbound, inbound } = await search({
      tripType: 'ROUND_TRIP',
      returnDate: addDaysUtc(returning, 2),
    });
    expect(outbound).toHaveLength(2);
    expect(inbound).toEqual([]);
  });

  it('ONE_WAY still returns inbound = [] (regression)', async () => {
    const { outbound, inbound } = await search({ tripType: 'ONE_WAY' });
    expect(outbound).toHaveLength(2);
    expect(inbound).toEqual([]);
  });
});
