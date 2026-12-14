import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { SeatStatus, type CreateBookingRequest } from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { Seat } from '../src/seats/seat.entity';
import {
  deleteFlightsOnRoutes,
  getDataSource,
  getRedis,
  insertFlight,
} from './support/flights.fixtures';

const ORIGIN = 'BRA';
const DESTINATION = 'BRB';

describe('POST /api/bookings with Redis unavailable (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  const day = addDaysUtc(todayUtc(), 4);

  function payload(flightId: string, seatId: string): CreateBookingRequest {
    return {
      flightId,
      contactEmail: 'ana@example.com',
      passengers: [
        { seatId, fullName: 'Ana Pérez', documentNumber: 'CC123456', extraBaggageCount: 0 },
      ],
      payment: {
        cardHolder: 'Ana Pérez',
        cardNumber: '4242424242424242',
        expiry: '12/99',
        cvv: '123',
      },
    };
  }

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
  });

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  it('fails closed with 503 and no internal details for a new booking, while keeping idempotent replay working', async () => {
    const flight = await insertFlight(db, {
      flightNumber: 'BR-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${day}T10:00:00Z`,
      seats: 2,
    });
    const seats = await db.getRepository(Seat).find({
      where: { flightId: flight.id },
      order: { rowNumber: 'ASC', columnLetter: 'ASC' },
    });
    const sessionId = randomUUID();
    const existingKey = randomUUID();

    await request(app.getHttpServer())
      .post(`/api/flights/${flight.id}/seats/${seats[0].id}/lock`)
      .send({ sessionId })
      .expect(200);
    const created = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionId)
      .set('idempotency-key', existingKey)
      .send(payload(flight.id, seats[0].id))
      .expect(201);

    getRedis(app).disconnect();

    const newAttempt = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionId)
      .set('idempotency-key', randomUUID())
      .send(payload(flight.id, seats[1].id))
      .expect(503);

    expect(newAttempt.body).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Servicio no disponible temporalmente, intenta de nuevo en un momento',
      errors: [],
    });
    expect(newAttempt.text).not.toMatch(/stack|ECONNREFUSED|Connection is closed|redis/i);
    const [seat1] = await db.getRepository(Seat).findBy({ id: seats[1].id });
    expect(seat1.status).toBe(SeatStatus.AVAILABLE);

    const replay = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('x-session-id', sessionId)
      .set('idempotency-key', existingKey)
      .send(payload(flight.id, seats[0].id))
      .expect(200);
    expect(replay.body.pnrCode).toBe(created.body.pnrCode);
  });
});
