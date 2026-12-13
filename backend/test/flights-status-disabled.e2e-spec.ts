import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { deleteFlightsOnRoutes, getDataSource, insertFlight } from './support/flights.fixtures';

const ORIGIN = 'TDA';
const DESTINATION = 'TDB';

describe('PATCH /api/flights/:id/status with STATUS_SIMULATOR_ENABLED=false (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let flightId: string;
  const previous = process.env.STATUS_SIMULATOR_ENABLED;

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    process.env.STATUS_SIMULATOR_ENABLED = 'false';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    flightId = (
      await insertFlight(db, {
        flightNumber: 'TD-OFF-1',
        origin: ORIGIN,
        destination: DESTINATION,
        departureTime: `${addDaysUtc(todayUtc(), 2)}T10:00:00Z`,
        seats: 0,
      })
    ).id;
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
    if (previous === undefined) delete process.env.STATUS_SIMULATOR_ENABLED;
    else process.env.STATUS_SIMULATOR_ENABLED = previous;
  });

  it('answers 404 like an unknown route and leaves the flight untouched', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/flights/${flightId}/status`)
      .send({ status: 'CANCELLED' })
      .expect(404);
    expect(res.body).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: `Cannot PATCH /api/flights/${flightId}/status`,
      errors: [],
    });
    const [row] = await db.query<Array<{ status: string }>>(
      'SELECT status FROM flights WHERE id = $1',
      [flightId],
    );
    expect(row.status).toBe('SCHEDULED');
  });

  it('search keeps working', async () => {
    await request(app.getHttpServer())
      .get('/api/flights')
      .query({
        tripType: 'ONE_WAY',
        origin: ORIGIN,
        destination: DESTINATION,
        departureDate: addDaysUtc(todayUtc(), 2),
      })
      .expect(200);
  });
});
