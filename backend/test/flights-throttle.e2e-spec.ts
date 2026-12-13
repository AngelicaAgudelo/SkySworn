import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';

describe('GET /api/flights — rate limit (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Own app instance: the throttler counter lives in memory per app.
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('request 61 within a minute → 429 in the error format', async () => {
    const server = app.getHttpServer();
    const query = {
      tripType: 'ONE_WAY',
      origin: 'TTA',
      destination: 'TTB',
      departureDate: addDaysUtc(todayUtc(), 1),
    };
    for (let i = 0; i < 60; i += 1) {
      await request(server).get('/api/flights').query(query).expect(200);
    }
    const res = await request(server).get('/api/flights').query(query).expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
    expect(res.headers['retry-after']).toBeDefined();
  });
});
