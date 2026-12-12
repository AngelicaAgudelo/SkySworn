import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

describe('Global throttler (e2e)', () => {
  let app: INestApplication;
  const previous = process.env.THROTTLE_LIMIT;

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    process.env.THROTTLE_LIMIT = '3';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.THROTTLE_LIMIT;
    else process.env.THROTTLE_LIMIT = previous;
  });

  it('the request over the per-IP limit gets 429 in the error format', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 3; i += 1) {
      await request(server).get('/api/health').expect(200);
    }
    const res = await request(server).get('/api/health').expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
    expect(res.headers['retry-after']).toBeDefined();
  });
});
