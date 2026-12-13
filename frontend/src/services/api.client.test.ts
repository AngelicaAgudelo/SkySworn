import { ApiError, apiRequest } from './api.client';
import { resetServerClock, serverNow } from './serverClock';

function mockFetch(response: {
  ok?: boolean;
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}) {
  const fn = vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    headers: new Headers(response.headers),
    json: async () => response.body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('apiRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetServerClock();
  });

  it.each([200, 409])(
    'learns the server clock from the Date header of any answer (%i), for the countdown (D6)',
    async (status) => {
      const serverTime = Date.now() + 120_000;
      mockFetch({
        ok: status < 400,
        status,
        body: { statusCode: status, message: 'x' },
        headers: { Date: new Date(serverTime).toUTCString() },
      });

      await apiRequest('/health').catch(() => undefined);

      expect(Math.abs(serverNow() - serverTime)).toBeLessThanOrEqual(1500);
    },
  );

  it('builds the URL from the configured base and parses JSON on 2xx', async () => {
    const fetchMock = mockFetch({ body: { status: 'ok' } });
    await expect(apiRequest('/health')).resolves.toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/health',
      expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }),
    );
  });

  it('serializes query params, skipping empty values', async () => {
    const fetchMock = mockFetch({ body: {} });
    await apiRequest('/flights', { query: { origin: 'BOG', returnDate: undefined, extra: '' } });
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/flights?origin=BOG');
  });

  it('sends a JSON body with Content-Type', async () => {
    const fetchMock = mockFetch({ body: {} });
    await apiRequest('/flights/1/status', { method: 'PATCH', body: { status: 'DELAYED' } });
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe('{"status":"DELAYED"}');
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('sends extra headers without a body or Content-Type', async () => {
    const fetchMock = mockFetch({ body: {} });
    await apiRequest('/x', { method: 'DELETE', headers: { 'x-session-id': 'abc' } });
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Accept: 'application/json', 'x-session-id': 'abc' });
  });

  it('throws ApiError with status, message and per-field errors[] on 400', async () => {
    const errors = [{ field: 'origin', message: 'Código IATA inválido' }];
    mockFetch({
      ok: false,
      status: 400,
      body: { statusCode: 400, error: 'Bad Request', message: 'Parámetros inválidos', errors },
    });
    const error = await apiRequest('/flights').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: 'Parámetros inválidos', errors });
  });

  it('falls back to a generic message when the error body is not valid JSON', async () => {
    const invalidJson = {
      ok: false,
      status: 502,
      headers: new Headers(),
      json: () => Promise.reject(new Error('x')),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(invalidJson));
    const error = await apiRequest('/health').catch((e: unknown) => e);
    expect(error).toMatchObject({
      status: 502,
      message: 'Ocurrió un error inesperado',
      errors: [],
    });
  });

  it('turns a network failure into ApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = await apiRequest('/health').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, message: 'No se pudo conectar con el servidor' });
  });
});
