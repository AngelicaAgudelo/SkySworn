import { ApiError, apiRequest } from './api.client';

function mockFetch(response: { ok?: boolean; status?: number; body?: unknown }) {
  const fn = vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    json: async () => response.body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('apiRequest', () => {
  afterEach(() => vi.unstubAllGlobals());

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
    const invalidJson = { ok: false, status: 502, json: () => Promise.reject(new Error('x')) };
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
