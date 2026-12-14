import { ApiError } from './api.client';
import { getHealth } from './health.service';

function respond(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => body,
  });
}

describe('getHealth', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('GETs /api/health with the caller signal and returns the body', async () => {
    const body = { status: 'ok', postgres: 'up', redis: 'up' };
    const fetchMock = respond(200, body);
    vi.stubGlobal('fetch', fetchMock);
    const { signal } = new AbortController();

    expect(await getHealth(signal)).toEqual(body);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/health');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', signal });
  });

  it('rejects with the 503 the API answers while a dependency is down', async () => {
    vi.stubGlobal('fetch', respond(503, { status: 'error', postgres: 'up', redis: 'down' }));

    const error = await getHealth().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
  });
});
