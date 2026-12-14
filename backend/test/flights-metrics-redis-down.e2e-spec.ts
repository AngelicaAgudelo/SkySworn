import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import type { Flight } from '../src/flights/flight.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'MRA';
const DESTINATION = 'MRB';

describe('GET /api/flights/:flightId/metrics with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let flight: Flight;

  beforeAll(async () => {
    // Own app instance: this file closes its Redis connection.
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    flight = await insertFlight(db, {
      flightNumber: 'MR-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${addDaysUtc(todayUtc(), 1)}T10:00:00Z`,
      seats: 12,
    });
    getRedis(app).disconnect();
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  it('fails closed with 503, a controlled message and no internal details', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/flights/${flight.id}/metrics`)
      .expect(503);

    expect(res.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
      errors: [],
    });
    expect(res.text).not.toMatch(/stack|ECONNREFUSED|Connection is closed|redis|locked/i);
  });
});
