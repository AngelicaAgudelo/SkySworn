import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.factory';
import { TEST_ENV } from './test-env';

describe('App (e2e): health and cross-cutting security', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/health', () => {
    it('responds 200 with real Postgres and Redis up', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').expect(200);
      expect(res.body).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
    });

    it('routes live under the /api prefix', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(404);
      expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found', errors: [] });
    });
  });

  describe('payload limit', () => {
    it('a JSON body > 10 kb gets 413 in the error format without a stack', async () => {
      const big = JSON.stringify({ data: 'x'.repeat(11 * 1024) });
      const res = await request(app.getHttpServer())
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send(big)
        .expect(413);
      expect(res.body).toEqual({
        statusCode: 413,
        error: 'Payload Too Large',
        message: 'El cuerpo de la petición supera el límite de 10kb',
        errors: [],
      });
      expect(res.text).not.toMatch(/stack|at .*\.js/);
    });

    it('malformed JSON gets 400 in the error format', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{"a":')
        .expect(400);
      expect(res.body).toMatchObject({ statusCode: 400, error: 'Bad Request', errors: [] });
    });
  });

  describe('CORS', () => {
    it('unauthorized origin: no Access-Control-Allow-Origin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', 'https://evil.example.com');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('authorized origin: header set to that origin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN);
      expect(res.headers['access-control-allow-origin']).toBe(TEST_ENV.FRONTEND_ORIGIN);
    });

    it('authorized origin: the Date header is readable, for the countdown clock offset (D6)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN);
      expect(res.headers['access-control-expose-headers']?.toLowerCase()).toContain('date');
      expect(res.headers.date).toBeDefined();
    });

    it('preflight from the authorized origin allows PATCH', async () => {
      const res = await request(app.getHttpServer())
        .options('/api/flights/x/status')
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN)
        .set('Access-Control-Request-Method', 'PATCH')
        .expect(204);
      expect(res.headers['access-control-allow-methods']).toContain('PATCH');
    });
  });

  describe('CORS for seat locks', () => {
    const path = '/api/flights/x/seats/y/lock';

    it.each(['POST', 'DELETE'])(
      'preflight of %s with x-session-id from the authorized origin is allowed',
      async (method) => {
        const res = await request(app.getHttpServer())
          .options(path)
          .set('Origin', TEST_ENV.FRONTEND_ORIGIN)
          .set('Access-Control-Request-Method', method)
          .set('Access-Control-Request-Headers', 'content-type,x-session-id')
          .expect(204);
        expect(res.headers['access-control-allow-origin']).toBe(TEST_ENV.FRONTEND_ORIGIN);
        expect(res.headers['access-control-allow-methods']).toContain(method);
        expect(res.headers['access-control-allow-headers']?.toLowerCase()).toContain(
          'x-session-id',
        );
      },
    );

    it('preflight from another origin gets no CORS headers', async () => {
      const res = await request(app.getHttpServer())
        .options(path)
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'DELETE')
        .set('Access-Control-Request-Headers', 'x-session-id');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('CORS for bookings', () => {
    const path = '/api/bookings';

    it('preflight of POST with idempotency-key and x-session-id from the authorized origin is allowed', async () => {
      const res = await request(app.getHttpServer())
        .options(path)
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type,idempotency-key,x-session-id')
        .expect(204);
      expect(res.headers['access-control-allow-origin']).toBe(TEST_ENV.FRONTEND_ORIGIN);
      expect(res.headers['access-control-allow-methods']).toContain('POST');
      const allowed = res.headers['access-control-allow-headers']?.toLowerCase().split(',');
      expect(allowed).toEqual(expect.arrayContaining(['idempotency-key', 'x-session-id']));
    });

    it('preflight with idempotency-key from another origin gets no CORS headers', async () => {
      const res = await request(app.getHttpServer())
        .options(path)
        .set('Origin', 'https://evil.example.com')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'idempotency-key,x-session-id');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('headers', () => {
    it('does not expose X-Powered-By', async () => {
      const res = await request(app.getHttpServer()).get('/api/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });
});
