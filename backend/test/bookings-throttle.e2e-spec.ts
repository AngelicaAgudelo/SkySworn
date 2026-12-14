import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

describe('POST /api/bookings — rate limit from BOOKING_THROTTLE_* (e2e)', () => {
  let app: INestApplication;
  const previous = process.env.BOOKING_THROTTLE_LIMIT;

  beforeAll(async () => {
    process.env.BOOKING_THROTTLE_LIMIT = '2';
    const { createApp } = await import('../src/app.factory');
    app = await createApp({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (previous === undefined) delete process.env.BOOKING_THROTTLE_LIMIT;
    else process.env.BOOKING_THROTTLE_LIMIT = previous;
  });

  function validBody() {
    return {
      flightId: randomUUID(),
      contactEmail: 'ana@example.com',
      passengers: [
        {
          seatId: randomUUID(),
          fullName: 'Ana Pérez',
          documentNumber: 'CC123456',
          extraBaggageCount: 0,
        },
      ],
      payment: {
        cardHolder: 'Ana Pérez',
        cardNumber: '4242424242424242',
        expiry: '12/99',
        cvv: '123',
      },
    };
  }

  it('answers 429 on POST after BOOKING_THROTTLE_LIMIT, while GET keeps the global limit (Q12, A8)', async () => {
    const server = app.getHttpServer();

    for (let i = 0; i < 2; i += 1) {
      const res = await request(server)
        .post('/api/bookings')
        .set('x-session-id', randomUUID())
        .set('idempotency-key', randomUUID())
        .send(validBody());
      expect(res.status).toBe(404);
      expect(res.headers['x-ratelimit-limit']).toBe('2');
    }

    const throttled = await request(server)
      .post('/api/bookings')
      .set('x-session-id', randomUUID())
      .set('idempotency-key', randomUUID())
      .send(validBody())
      .expect(429);
    expect(throttled.body).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      errors: [],
    });
    expect(throttled.headers['retry-after']).toBeDefined();

    for (let i = 0; i < 3; i += 1) {
      await request(server)
        .get('/api/bookings/ABC234')
        .set('x-session-id', randomUUID())
        .expect(404);
    }
  });
});
