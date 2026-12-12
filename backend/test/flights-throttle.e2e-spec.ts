import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';

/** A1: la búsqueda admite 60 req/min por IP; la petición 61 responde 429. */
describe('GET /api/flights — rate limit (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Instancia propia: el contador del throttler vive en memoria por app.
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('la petición 61 en un minuto → 429 con el formato de error', async () => {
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
