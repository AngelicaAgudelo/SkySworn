import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'TUA';
const DESTINATION = 'TUB';

describe('GET /api/flights with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  const day = addDaysUtc(todayUtc(), 1);

  beforeAll(async () => {
    // Own app instance: this file closes its Redis connection.
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await insertFlight(db, {
      flightNumber: 'TU-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T10:00:00Z`,
    });
    getRedis(app).disconnect();
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  it('answers 503 with a controlled message and no internal details', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({ tripType: 'ONE_WAY', origin: ORIGIN, destination: DESTINATION, departureDate: day })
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
