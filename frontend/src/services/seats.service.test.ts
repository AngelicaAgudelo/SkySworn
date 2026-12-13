import { getSeatMap, lockSeat, releaseSeat } from './seats.service';

describe('getSeatMap', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends GET /api/flights/:flightId/seats and returns the seat map', async () => {
    const body = { flightId: 'abc', seats: [] };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => body });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSeatMap('abc')).resolves.toEqual(body);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/flights/abc/seats');
    expect(init.method).toBe('GET');
  });

  it('encodes the flight id in the path', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await getSeatMap('../health');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/flights/..%2Fhealth/seats');
  });
});

describe('lockSeat', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends POST /api/flights/:flightId/seats/:seatId/lock with the session and the cap', async () => {
    const seat = { id: 's1', status: 'LOCKED' };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => seat });
    vi.stubGlobal('fetch', fetchMock);

    await expect(lockSeat('f1', 's1', { sessionId: 'abc', maxSeats: 2 })).resolves.toEqual(seat);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/flights/f1/seats/s1/lock');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ sessionId: 'abc', maxSeats: 2 });
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('encodes both ids in the path', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await lockSeat('../a', 'b/c', { sessionId: 'abc' });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/flights/..%2Fa/seats/b%2Fc/lock',
    );
  });
});

describe('releaseSeat', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends DELETE /api/flights/:flightId/seats/:seatId/lock with the session in x-session-id', async () => {
    const body = { flightId: 'f1', seatId: 's1', status: 'AVAILABLE' };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => body });
    vi.stubGlobal('fetch', fetchMock);

    await expect(releaseSeat('f1', 's1', 'abc')).resolves.toEqual(body);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/flights/f1/seats/s1/lock');
    expect(init.method).toBe('DELETE');
    expect(init.headers['x-session-id']).toBe('abc');
    expect(init.body).toBeUndefined();
  });

  it('encodes both ids in the path', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await releaseSeat('../a', 'b/c', 'abc');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/flights/..%2Fa/seats/b%2Fc/lock',
    );
  });
});
