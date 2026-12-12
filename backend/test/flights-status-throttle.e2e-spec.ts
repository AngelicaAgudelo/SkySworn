import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.factory';

const MISSING_V4 = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';

describe('PATCH /api/flights/:id/status — rate limit (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Own app instance: the throttler counter lives in memory per app.
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('request 21 within a minute → 429 in the error format', async () => {
    const server = app.getHttpServer();
    for (let i = 0; i < 20; i += 1) {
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
