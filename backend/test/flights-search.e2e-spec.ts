import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import type { FlightSearchResponseDTO } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
  putSeatLock,
} from './support/flights.fixtures';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'TSA';
const DESTINATION = 'TSB';

describe('GET /api/flights — ONE_WAY search (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  const day = addDaysUtc(todayUtc(), 2);
  const nextDay = addDaysUtc(day, 1);
  const prevDay = addDaysUtc(day, -1);
  const ids: Record<string, string> = {};
  const lockKeys: string[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);

    // Inserted out of order to exercise the ORDER BY.
    const fixtures = [
      { key: 'noon', flightNumber: 'TS-NOON', departureTime: `${day}T12:00:00Z`, bookedSeats: 3 },
      { key: 'night', flightNumber: 'TS-NIGHT', departureTime: `${day}T23:30:00Z` },
      { key: 'midnight', flightNumber: 'TS-MIDNIGHT', departureTime: `${day}T00:00:00Z` },
      { key: 'nextDay', flightNumber: 'TS-NEXT', departureTime: `${nextDay}T00:30:00Z` },
      { key: 'prevDay', flightNumber: 'TS-PREV', departureTime: `${prevDay}T23:59:00Z` },
      { key: 'other', flightNumber: 'TS-OTHER', departureTime: `${day}T08:00:00Z` },
    ];
    for (const f of fixtures) {
      const [origin, destination] =
        f.key === 'other' ? [DESTINATION, ORIGIN] : [ORIGIN, DESTINATION];
      const flight = await insertFlight(db, { ...f, origin, destination });
      ids[f.key] = flight.id;
    }

    // 2 active locks on "noon", 1 on another flight and 1 that expires right away.
    lockKeys.push(await putSeatLock(redis, ids.noon));
    lockKeys.push(await putSeatLock(redis, ids.noon));
    lockKeys.push(await putSeatLock(redis, ids.night));
    lockKeys.push(await putSeatLock(redis, ids.noon, { ttlMs: 50 }));
    await new Promise((resolve) => setTimeout(resolve, 150));
  });

  afterAll(async () => {
    if (lockKeys.length > 0) await redis.del(...lockKeys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  async function search(origin = ORIGIN, destination = DESTINATION) {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin, destination, departureDate: day })
      .expect(200);
    return res.body as FlightSearchResponseDTO;
  }

  it('returns only the route flights within [day 00:00Z, day+1 00:00Z) UTC, ordered', async () => {
    const { outbound } = await search();
    expect(outbound.map((f) => f.flightNumber)).toEqual(['TS-MIDNIGHT', 'TS-NOON', 'TS-NIGHT']);
    const times = outbound.map((f) => Date.parse(f.departureTime));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('applies the default search rate limit (Q11: 60 per minute)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin: ORIGIN, destination: DESTINATION, departureDate: day })
      .expect(200);
    expect(res.headers['x-ratelimit-limit']).toBe('60');
  });

  it('includes the 23:30Z flight and excludes the next-day 00:30Z one', async () => {
    const { outbound } = await search();
    const numbers = outbound.map((f) => f.flightNumber);
    expect(numbers).toContain('TS-NIGHT');
    expect(numbers).not.toContain('TS-NEXT');
    expect(numbers).not.toContain('TS-PREV');
  });

  it('availableSeats = total − BOOKED − active locks (120 − 3 − 2 = 115)', async () => {
    const { outbound } = await search();
    const noon = outbound.find((f) => f.id === ids.noon);
    expect(noon?.availableSeats).toBe(115);
  });

  it('a lock on another flight only counts for that flight', async () => {
    const { outbound } = await search();
    expect(outbound.find((f) => f.id === ids.night)?.availableSeats).toBe(119);
    expect(outbound.find((f) => f.id === ids.midnight)?.availableSeats).toBe(120);
  });

  it('FlightDTO exposes exactly the 9 public fields', async () => {
    const { outbound } = await search();
    expect(Object.keys(outbound[0]).sort()).toEqual(
      [
        'arrivalTime',
        'availableSeats',
        'basePrice',
        'departureTime',
        'destination',
        'flightNumber',
        'id',
        'origin',
        'status',
      ].sort(),
    );
    expect(outbound[0]).toMatchObject({
      id: ids.midnight,
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T00:00:00.000Z`,
      arrivalTime: `${day}T01:00:00.000Z`,
      basePrice: 200000,
      status: 'SCHEDULED',
    });
    expect(typeof outbound[0].basePrice).toBe('number');
  });

  it('ONE_WAY returns inbound = []', async () => {
    expect((await search()).inbound).toEqual([]);
  });

  it("origin=' tsa ' is normalized and accepted", async () => {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin: ' tsa ', destination: 'tsb', departureDate: day })
      .expect(200);
    expect((res.body as FlightSearchResponseDTO).outbound).toHaveLength(3);
  });

  it('a route without flights returns empty lists', async () => {
    expect(await search('TSB', 'TSZ')).toEqual({ outbound: [], inbound: [] });
  });
});
