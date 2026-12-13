import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

const MISSING_V4 = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';

describe('PATCH /api/flights/:id/status — rate limit from STATUS_THROTTLE_* (e2e)', () => {
  let app: INestApplication;
  const previous = process.env.STATUS_THROTTLE_LIMIT;

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    process.env.STATUS_THROTTLE_LIMIT = '2';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.STATUS_THROTTLE_LIMIT;
    else process.env.STATUS_THROTTLE_LIMIT = previous;
  });

  it('the request over the configured limit gets 429 in the error format', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 2; i += 1) {
      await request(server)
        .patch(`/api/flights/${MISSING_V4}/status`)
        .send({ status: 'DELAYED' })
        .expect(404);
    }
    const res = await request(server)
      .patch(`/api/flights/${MISSING_V4}/status`)
      .send({ status: 'DELAYED' })
      .expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
    expect(res.headers['retry-after']).toBeDefined();
  });
});
