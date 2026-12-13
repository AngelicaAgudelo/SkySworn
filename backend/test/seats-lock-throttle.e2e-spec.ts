import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

describe('POST and DELETE /api/flights/:flightId/seats/:seatId/lock — rate limit from SEAT_LOCK_THROTTLE_* (e2e)', () => {
  let app: INestApplication;
  const previous = process.env.SEAT_LOCK_THROTTLE_LIMIT;

  beforeAll(async () => {
    // ConfigModule reads the environment when AppModule is imported, so set it before the dynamic import.
    process.env.SEAT_LOCK_THROTTLE_LIMIT = '2';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.SEAT_LOCK_THROTTLE_LIMIT;
    else process.env.SEAT_LOCK_THROTTLE_LIMIT = previous;
  });

  it('the request over the configured limit gets 429 in the error format', async () => {
    const server = app.getHttpServer();
    const path = `/api/flights/${randomUUID()}/seats/${randomUUID()}/lock`;
    for (let i = 0; i < 2; i += 1) {
      const res = await request(server).post(path).send({ sessionId: randomUUID() });
      expect(res.status).toBe(404);
      expect(res.headers['x-ratelimit-limit']).toBe('2');
    }
    const res = await request(server).post(path).send({ sessionId: randomUUID() }).expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('DELETE is limited by the same configuration (Q11)', async () => {
    const server = app.getHttpServer();
    const path = `/api/flights/${randomUUID()}/seats/${randomUUID()}/lock`;
    for (let i = 0; i < 2; i += 1) {
      const res = await request(server).delete(path).set('x-session-id', randomUUID());
      expect(res.status).toBe(404);
      expect(res.headers['x-ratelimit-limit']).toBe('2');
    }
    const res = await request(server).delete(path).set('x-session-id', randomUUID()).expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, error: 'Too Many Requests', errors: [] });
  });
});
