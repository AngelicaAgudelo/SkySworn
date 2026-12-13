import { getSeatMap } from './seats.service';

describe('getSeatMap', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends GET /api/flights/:flightId/seats and returns the seat map', async () => {
    const body = { flightId: 'abc', seats: [] };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getSeatMap('abc')).resolves.toEqual(body);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/flights/abc/seats');
    expect(init.method).toBe('GET');
  });

  it('encodes the flight id in the path', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await getSeatMap('../health');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/flights/..%2Fhealth/seats');
  });
});
