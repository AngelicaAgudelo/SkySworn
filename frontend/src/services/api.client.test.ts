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

  it('arma la URL con la base configurada y parsea JSON en 2xx', async () => {
    const fetchMock = mockFetch({ body: { status: 'ok' } });
    await expect(apiRequest('/health')).resolves.toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/health',
      expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }),
    );
  });

  it('serializa query params omitiendo valores vacíos', async () => {
    const fetchMock = mockFetch({ body: {} });
    await apiRequest('/flights', { query: { origin: 'BOG', returnDate: undefined, extra: '' } });
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/flights?origin=BOG');
  });

  it('envía cuerpo JSON con Content-Type', async () => {
    const fetchMock = mockFetch({ body: {} });
    await apiRequest('/flights/1/status', { method: 'PATCH', body: { status: 'DELAYED' } });
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('PATCH');
    expect(init.body).toBe('{"status":"DELAYED"}');
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('en 400 lanza ApiError con status, mensaje y errors[] por campo', async () => {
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

  it('si el error no trae JSON válido usa un mensaje genérico', async () => {
    const invalidJson = { ok: false, status: 502, json: () => Promise.reject(new Error('x')) };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(invalidJson));
    const error = await apiRequest('/health').catch((e: unknown) => e);
    expect(error).toMatchObject({
      status: 502,
      message: 'Ocurrió un error inesperado',
      errors: [],
    });
  });

  it('un fallo de red se convierte en ApiError con status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = await apiRequest('/health').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, message: 'No se pudo conectar con el servidor' });
  });
});
