import { searchFlights, updateFlightStatus } from './flights.service';

describe('searchFlights', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds the GET /api/flights query string and returns the response', async () => {
    const body = { outbound: [], inbound: [] };
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => body });
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchFlights({
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
    });

    expect(result).toEqual(body);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/flights?tripType=ONE_WAY&origin=BOG&destination=MDE&departureDate=2026-12-20',
    );
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
  });

  it('omits returnDate when absent', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await searchFlights({
      tripType: 'ONE_WAY',
      origin: 'BOG',
      destination: 'MDE',
      departureDate: '2026-12-20',
      returnDate: undefined,
    });
    expect(fetchMock.mock.calls[0][0]).not.toContain('returnDate');
  });
});

describe('updateFlightStatus', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends PATCH /api/flights/:id/status with a JSON body and returns the flight', async () => {
    const flight = { id: 'abc', status: 'DELAYED' };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => flight,
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(updateFlightStatus('abc', 'DELAYED')).resolves.toEqual(flight);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/flights/abc/status');
    expect(init.method).toBe('PATCH');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ status: 'DELAYED' });
  });

  it('encodes the id in the path', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await updateFlightStatus('../health', 'DELAYED');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/flights/..%2Fhealth/status');
  });
});
