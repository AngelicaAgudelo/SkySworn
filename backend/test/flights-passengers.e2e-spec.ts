import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import type Redis from 'ioredis';
import type { ApiErrorResponse, FlightSearchResponseDTO } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { ALMOST_FULL_AVAILABLE_SEATS } from '../src/database/seed/seed';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
  putSeatLock,
} from './support/flights.fixtures';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'TPA';
const DESTINATION = 'TPB';
const TOTAL_SEATS = 120;

describe('GET /api/flights — passengers (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  const day = addDaysUtc(todayUtc(), 2);
  const returnDay = addDaysUtc(day, 1);
  const lockKeys: string[] = [];

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    redis = getRedis(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);

    // Same free seats as the seed's almost full flight.
    await insertFlight(db, {
      flightNumber: 'TP-ALMOST',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T08:00:00Z`,
      bookedSeats: TOTAL_SEATS - ALMOST_FULL_AVAILABLE_SEATS,
    });
    // One more free seat in PostgreSQL, taken back by an active lock.
    const locked = await insertFlight(db, {
      flightNumber: 'TP-LOCKED',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T10:00:00Z`,
      bookedSeats: TOTAL_SEATS - ALMOST_FULL_AVAILABLE_SEATS - 1,
    });
    lockKeys.push(await putSeatLock(redis, locked.id));
    await insertFlight(db, {
      flightNumber: 'TP-ROOMY',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T12:00:00Z`,
    });
    await insertFlight(db, {
      flightNumber: 'TP-BACK-ALMOST',
      origin: DESTINATION,
      destination: ORIGIN,
      departureTime: `${returnDay}T09:00:00Z`,
      bookedSeats: TOTAL_SEATS - ALMOST_FULL_AVAILABLE_SEATS,
    });
    await insertFlight(db, {
      flightNumber: 'TP-BACK-ROOMY',
      origin: DESTINATION,
      destination: ORIGIN,
      departureTime: `${returnDay}T15:00:00Z`,
    });
  });

  afterAll(async () => {
    if (lockKeys.length > 0) await redis.del(...lockKeys);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  function oneWay(passengers?: string) {
    return request(app.getHttpServer())
      .get('/api/flights')
      .query({
        tripType: 'ONE_WAY',
        origin: ORIGIN,
        destination: DESTINATION,
        departureDate: day,
        ...(passengers === undefined ? {} : { passengers }),
      });
  }

  async function flightNumbers(passengers?: string): Promise<string[]> {
    const res = await oneWay(passengers).expect(200);
    return (res.body as FlightSearchResponseDTO).outbound.map((f) => f.flightNumber);
  }

  it('without passengers behaves as 1 passenger', async () => {
    expect(await flightNumbers()).toEqual(['TP-ALMOST', 'TP-LOCKED', 'TP-ROOMY']);
    expect(await flightNumbers('1')).toEqual(['TP-ALMOST', 'TP-LOCKED', 'TP-ROOMY']);
  });

  it(`keeps the almost full flight with exactly ${ALMOST_FULL_AVAILABLE_SEATS} passengers`, async () => {
    const res = await oneWay(String(ALMOST_FULL_AVAILABLE_SEATS)).expect(200);
    const { outbound } = res.body as FlightSearchResponseDTO;
    expect(outbound.map((f) => [f.flightNumber, f.availableSeats])).toEqual([
      ['TP-ALMOST', ALMOST_FULL_AVAILABLE_SEATS],
      ['TP-LOCKED', ALMOST_FULL_AVAILABLE_SEATS],
      ['TP-ROOMY', TOTAL_SEATS],
    ]);
  });

  it(`excludes it with ${ALMOST_FULL_AVAILABLE_SEATS + 1} passengers, active locks included`, async () => {
    expect(await flightNumbers(String(ALMOST_FULL_AVAILABLE_SEATS + 1))).toEqual(['TP-ROOMY']);
  });

  it('applies the same rule to the inbound leg of a ROUND_TRIP', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({
        tripType: 'ROUND_TRIP',
        origin: ORIGIN,
        destination: DESTINATION,
        departureDate: day,
        returnDate: returnDay,
        passengers: String(ALMOST_FULL_AVAILABLE_SEATS + 1),
      })
      .expect(200);
    const { outbound, inbound } = res.body as FlightSearchResponseDTO;
    expect(outbound.map((f) => f.flightNumber)).toEqual(['TP-ROOMY']);
    expect(inbound.map((f) => f.flightNumber)).toEqual(['TP-BACK-ROOMY']);
  });

  it.each(['0', '7', '1.5', 'abc', '1e0', ''])(
    'passengers=%j → 400 on passengers without echoing the value',
    async (passengers) => {
      const res = await oneWay(passengers).expect(400);
      const body = res.body as ApiErrorResponse;
      expect(body.errors.map((e) => e.field)).toEqual(['passengers']);
      expect(body.errors[0].message).toBe('Debe ser un número entero entre 1 y 6');
    },
  );
});
