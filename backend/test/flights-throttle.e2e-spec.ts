import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';

describe('GET /api/flights — rate limit from SEARCH_THROTTLE_* (e2e)', () => {
  let app: INestApplication;
  const previous = process.env.SEARCH_THROTTLE_LIMIT;

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    process.env.SEARCH_THROTTLE_LIMIT = '2';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.SEARCH_THROTTLE_LIMIT;
    else process.env.SEARCH_THROTTLE_LIMIT = previous;
  });

  it('the request over the configured limit gets 429 in the error format', async () => {
    const server = app.getHttpServer();
    const query = {
      tripType: 'ONE_WAY',
      origin: 'TTA',
      destination: 'TTB',
      departureDate: addDaysUtc(todayUtc(), 1),
    };
    for (let i = 0; i < 2; i += 1) {
      const ok = await request(server).get('/api/flights').query(query).expect(200);
      expect(ok.headers['x-ratelimit-limit']).toBe('2');
    }
    const res = await request(server).get('/api/flights').query(query).expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
    expect(res.headers['retry-after']).toBeDefined();
  });
});
