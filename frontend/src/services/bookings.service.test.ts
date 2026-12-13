import type { CreateBookingRequest } from '@skysworn/shared';
import { ApiError } from './api.client';
import { createBooking, getBookingByPnr } from './bookings.service';

const SESSION_ID = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
const KEY = '7c4b2a10-3e5f-4d6a-8b9c-0d1e2f3a4b5c';

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => body,
  });
}

describe('createBooking', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends POST /api/bookings with the session and idempotency headers, never in the URL', async () => {
    const confirmation = { pnrCode: 'ABC234' };
    const fetchMock = respond(201, confirmation);
    vi.stubGlobal('fetch', fetchMock);
    const body = { flightId: 'f1' } as CreateBookingRequest;

    await expect(
      createBooking(body, { sessionId: SESSION_ID, idempotencyKey: KEY }),
    ).resolves.toEqual(confirmation);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/bookings');
    expect(init.method).toBe('POST');
    expect(init.headers['x-session-id']).toBe(SESSION_ID);
    expect(init.headers['idempotency-key']).toBe(KEY);
    expect(JSON.parse(init.body as string)).toEqual(body);
  });

  it('rejects with the field errors of the API', async () => {
    const errors = [{ field: 'seatIds', message: '3A' }];
    vi.stubGlobal(
      'fetch',
      respond(409, { statusCode: 409, error: 'Conflict', message: 'Conflicto', errors }),
    );

    const error = await createBooking({} as CreateBookingRequest, {
      sessionId: SESSION_ID,
      idempotencyKey: KEY,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, errors });
  });
});

describe('getBookingByPnr', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends GET /api/bookings/:pnrCode with the session header', async () => {
    const fetchMock = respond(200, { pnrCode: 'ABC234' });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await getBookingByPnr('ABC234', SESSION_ID, controller.signal);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/bookings/ABC234');
    expect(init.method).toBe('GET');
    expect(init.headers['x-session-id']).toBe(SESSION_ID);
    expect(init.signal).toBe(controller.signal);
  });

  it('encodes the PNR in the path', async () => {
    const fetchMock = respond(200, {});
    vi.stubGlobal('fetch', fetchMock);
    await getBookingByPnr('../x', SESSION_ID);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/bookings/..%2Fx');
  });
});
