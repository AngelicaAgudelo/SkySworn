import { searchFlights } from './flights.service';

describe('searchFlights', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('arma el query string de GET /api/flights y devuelve la respuesta', async () => {
    const body = { outbound: [], inbound: [] };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body });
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

  it('no envía returnDate cuando no viene', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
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
