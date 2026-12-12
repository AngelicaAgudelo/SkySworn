import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { ApiErrorResponse } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';

/** Spec §7 / §10: toda entrada inválida de GET /api/flights responde 400 con detalle por campo. */
describe('GET /api/flights — validación (e2e)', () => {
  let app: INestApplication;
  const tomorrow = addDaysUtc(todayUtc(), 1);
  const valid: Record<string, string> = {
    tripType: 'ONE_WAY',
    origin: 'BOG',
    destination: 'MDE',
    departureDate: tomorrow,
  };

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  function search(query: Record<string, string | undefined>) {
    const params = Object.fromEntries(
      Object.entries({ ...valid, ...query }).filter(([, v]) => v !== undefined),
    ) as Record<string, string>;
    return request(app.getHttpServer()).get('/api/flights').query(params);
  }

  it.each([
    ['falta tripType', { tripType: undefined }, 'tripType'],
    ['tripType=FOO', { tripType: 'FOO' }, 'tripType'],
    ['falta origin', { origin: undefined }, 'origin'],
    ['origin=BO', { origin: 'BO' }, 'origin'],
    ['origin=B0G', { origin: 'B0G' }, 'origin'],
    ['origin=BOG;', { origin: 'BOG;' }, 'origin'],
    ['origin=<script>', { origin: '<script>' }, 'origin'],
    ["origin=' OR 1=1--", { origin: "' OR 1=1--" }, 'origin'],
    ['falta destination', { destination: undefined }, 'destination'],
    ["origin=' bog ' y destination=BOG", { origin: ' bog ', destination: 'BOG' }, 'destination'],
    ['falta departureDate', { departureDate: undefined }, 'departureDate'],
    ['departureDate=2026-02-30', { departureDate: '2026-02-30' }, 'departureDate'],
    ['departureDate=mañana', { departureDate: 'mañana' }, 'departureDate'],
    ['departureDate=2026/12/20', { departureDate: '2026/12/20' }, 'departureDate'],
    ['fecha pasada', { departureDate: addDaysUtc(todayUtc(), -1) }, 'departureDate'],
    ['returnDate en ONE_WAY', { returnDate: addDaysUtc(tomorrow, 3) }, 'returnDate'],
    ['parámetro extra foo=1', { foo: '1' }, 'foo'],
  ])('%s → 400 con errors[].field = %s', async (_label, query, field) => {
    const res = await search(query).expect(400);
    const body = res.body as ApiErrorResponse;
    expect(body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
    expect(body.errors.map((e) => e.field)).toContain(field);
    expect(res.text).not.toMatch(/stack|QueryFailedError|SELECT/i);
  });

  it('un parámetro repetido (origin=BOG&origin=MDE) → 400, nunca 500', async () => {
    const res = await request(app.getHttpServer())
      .get(
        `/api/flights?tripType=ONE_WAY&origin=BOG&origin=MDE&destination=CTG&departureDate=${tomorrow}`,
      )
      .expect(400);
    expect((res.body as ApiErrorResponse).errors.map((e) => e.field)).toContain('origin');
  });
});
