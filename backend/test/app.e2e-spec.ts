import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.factory';
import { TEST_ENV } from './test-env';

describe('App (e2e): health y seguridad transversal', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/health', () => {
    it('responde 200 con Postgres y Redis reales arriba', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').expect(200);
      expect(res.body).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
    });

    it('las rutas viven bajo el prefijo /api', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(404);
      expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found', errors: [] });
    });
  });

  describe('límite de payload', () => {
    it('un body JSON > 10 kb responde 413 con el formato de error y sin stack', async () => {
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

    it('un JSON malformado responde 400 con el formato de error', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{"a":')
        .expect(400);
      expect(res.body).toMatchObject({ statusCode: 400, error: 'Bad Request', errors: [] });
    });
  });

  describe('CORS', () => {
    it('origen no autorizado: sin Access-Control-Allow-Origin', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', 'https://evil.example.com');
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('origen autorizado: header presente con ese origen', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/health')
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN);
      expect(res.headers['access-control-allow-origin']).toBe(TEST_ENV.FRONTEND_ORIGIN);
    });

    it('preflight de origen autorizado permite PATCH', async () => {
      const res = await request(app.getHttpServer())
        .options('/api/flights/x/status')
        .set('Origin', TEST_ENV.FRONTEND_ORIGIN)
        .set('Access-Control-Request-Method', 'PATCH')
        .expect(204);
      expect(res.headers['access-control-allow-methods']).toContain('PATCH');
    });
  });

  describe('cabeceras', () => {
    it('no expone X-Powered-By', async () => {
      const res = await request(app.getHttpServer()).get('/api/health');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });
});
