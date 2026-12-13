import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import {
  FLIGHT_STATUS_CHANGED,
  type ApiErrorResponse,
  type FlightDTO,
  type FlightStatusChangedPayload,
} from '@skysworn/shared';
import { createApp } from '../src/app.factory';
import { addDaysUtc, todayUtc } from '../src/common/validation/calendar-date';
import { deleteFlightsOnRoutes, getDataSource, insertFlight } from './support/flights.fixtures';

/** Routes reserved for this file so it never clashes with other test data. */
const ORIGIN = 'TSA';
const DESTINATION = 'TSB';
const MISSING_V4 = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';

/** Stays under the 20 PATCH/min limit: every test shares one app instance. */
describe('PATCH /api/flights/:id/status (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let emit: jest.SpyInstance;
  let flightId: string;

  beforeAll(async () => {
    app = await createApp({ logger: false });
    await app.init();
    db = getDataSource(app);
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    const flight = await insertFlight(db, {
      flightNumber: 'TS-STATUS-1',
      origin: ORIGIN,
      destination: DESTINATION,
      departureTime: `${addDaysUtc(todayUtc(), 2)}T10:00:00Z`,
      bookedSeats: 4,
    });
    flightId = flight.id;
    emit = jest.spyOn(app.get(EventEmitter2), 'emit');
  });

  beforeEach(() => emit.mockClear());

  afterAll(async () => {
    await deleteFlightsOnRoutes(db, [ORIGIN, DESTINATION]);
    await app.close();
  });

  const patch = (id: string, body: unknown) =>
    request(app.getHttpServer())
      .patch(`/api/flights/${id}/status`)
      .set('Content-Type', 'application/json')
      .send(body as object);

  async function readRow(id: string) {
    const [row] = await db.query<Array<{ status: string; updated_at: Date }>>(
      'SELECT status, updated_at FROM flights WHERE id = $1',
      [id],
    );
    return row;
  }

  describe('400', () => {
    it.each([
      ['id=abc', 'abc', { status: 'DELAYED' }, 'id'],
      ['a valid v1 UUID', 'a8098c1a-f86e-11da-bd1a-00112444be1e', { status: 'DELAYED' }, 'id'],
      ['status=LANDED', null, { status: 'LANDED' }, 'status'],
      ['body without status', null, {}, 'status'],
      ['an extra field', null, { status: 'DELAYED', availableSeats: 0 }, 'availableSeats'],
    ])('%s → 400 with errors[].field = %s, no event', async (_label, id, body, field) => {
      const res = await patch(id ?? flightId, body).expect(400);
      const error = res.body as ApiErrorResponse;
      expect(error).toMatchObject({ statusCode: 400, error: 'Bad Request' });
      expect(error.errors.map((e) => e.field)).toContain(field);
      expect(emit).not.toHaveBeenCalledWith(FLIGHT_STATUS_CHANGED, expect.anything());
    });

    it('a JSON array body → 400, never 500', async () => {
      await patch(flightId, [{ status: 'DELAYED' }]).expect(400);
    });

    it('leaves the row untouched', async () => {
      expect((await readRow(flightId)).status).toBe('SCHEDULED');
    });
  });

  it('unknown v4 UUID → 404 in the error format, no event', async () => {
    const res = await patch(MISSING_V4, { status: 'DELAYED' }).expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, error: 'Not Found', errors: [] });
    expect(emit).not.toHaveBeenCalledWith(FLIGHT_STATUS_CHANGED, expect.anything());
  });

  it('200: returns the FlightDTO, persists the status, advances updated_at and emits once', async () => {
    const before = await readRow(flightId);

    const res = await patch(flightId, { status: 'DELAYED' }).expect(200);

    const body = res.body as FlightDTO;
    expect(body).toMatchObject({
      id: flightId,
      flightNumber: 'TS-STATUS-1',
      status: 'DELAYED',
      availableSeats: 116,
    });
    expect(Object.keys(body)).toHaveLength(9);

    const after = await readRow(flightId);
    expect(after.status).toBe('DELAYED');
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());

    const events = emit.mock.calls.filter(([name]) => name === FLIGHT_STATUS_CHANGED);
    expect(events).toHaveLength(1);
    const payload = events[0][1] as FlightStatusChangedPayload;
    expect(payload).toEqual({
      flightId,
      status: 'DELAYED',
      updatedAt: after.updated_at.toISOString(),
    });
    expect(new Date(payload.updatedAt).toISOString()).toBe(payload.updatedAt);
  });

  it('transitions are free: CANCELLED → SCHEDULED is accepted', async () => {
    await patch(flightId, { status: 'CANCELLED' }).expect(200);
    const res = await patch(flightId, { status: 'SCHEDULED' }).expect(200);
    expect((res.body as FlightDTO).status).toBe('SCHEDULED');
    expect((await readRow(flightId)).status).toBe('SCHEDULED');
  });

  it('the new status shows up in the search', async () => {
    await patch(flightId, { status: 'SOLD_OUT' }).expect(200);
    const res = await request(app.getHttpServer())
      .get('/api/flights')
      .query({
        tripType: 'ONE_WAY',
        origin: ORIGIN,
        destination: DESTINATION,
        departureDate: addDaysUtc(todayUtc(), 2),
      })
      .expect(200);
    expect(res.body.outbound[0]).toMatchObject({ id: flightId, status: 'SOLD_OUT' });
  });
});
