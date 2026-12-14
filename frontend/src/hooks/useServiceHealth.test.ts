import { act, renderHook } from '@testing-library/react';
import type { HealthResponse } from '@skysworn/shared';
import { ApiError } from '../services/api.client';
import * as healthService from '../services/health.service';
import { HEALTH_POLL_MS, useServiceHealth } from './useServiceHealth';

const OK: HealthResponse = { status: 'ok', postgres: 'up', redis: 'up' };
const DOWN = new ApiError(503, 'Servicio no disponible temporalmente', []);

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Lets the pending health promise settle. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

describe('useServiceHealth', () => {
  let getHealth: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
    getHealth = vi.spyOn(healthService, 'getHealth');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts as checking and reports the first answer', async () => {
    getHealth.mockResolvedValue(OK);
    const { result } = renderHook(() => useServiceHealth());
    expect(result.current).toBe('checking');
    await settle();
    expect(result.current).toBe('up');
  });

  it('recovers from down to up on the next poll, without remounting', async () => {
    getHealth.mockRejectedValueOnce(DOWN).mockResolvedValue(OK);
    const { result } = renderHook(() => useServiceHealth());
    await settle();
    expect(result.current).toBe('down');

    await act(() => vi.advanceTimersByTimeAsync(HEALTH_POLL_MS));
    expect(result.current).toBe('up');
    expect(getHealth).toHaveBeenCalledTimes(2);
  });

  it('reports down when the API answers but a dependency is down', async () => {
    getHealth
      .mockResolvedValueOnce(OK)
      .mockResolvedValue({ ...OK, status: 'error', redis: 'down' });
    const { result } = renderHook(() => useServiceHealth());
    await settle();
    await act(() => vi.advanceTimersByTimeAsync(HEALTH_POLL_MS));
    expect(result.current).toBe('down');
  });

  it('does not poll a hidden tab and checks again as soon as it is visible', async () => {
    getHealth.mockRejectedValueOnce(DOWN).mockResolvedValue(OK);
    const { result } = renderHook(() => useServiceHealth());
    await settle();

    act(() => setVisibility('hidden'));
    await act(() => vi.advanceTimersByTimeAsync(HEALTH_POLL_MS * 4));
    expect(getHealth).toHaveBeenCalledTimes(1);
    expect(result.current).toBe('down');

    act(() => setVisibility('visible'));
    await settle();
    expect(getHealth).toHaveBeenCalledTimes(2);
    expect(result.current).toBe('up');
  });

  it('checks again when the browser comes back online', async () => {
    getHealth.mockRejectedValueOnce(DOWN).mockResolvedValue(OK);
    const { result } = renderHook(() => useServiceHealth());
    await settle();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(result.current).toBe('up');
  });

  it('keeps the newest answer when an older check resolves late', async () => {
    let resolveFirst!: (value: HealthResponse) => void;
    getHealth
      .mockReturnValueOnce(new Promise<HealthResponse>((resolve) => (resolveFirst = resolve)))
      .mockRejectedValue(DOWN);
    const { result } = renderHook(() => useServiceHealth());

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(result.current).toBe('down');

    await act(async () => resolveFirst(OK));
    expect(result.current).toBe('down');
  });

  it('stops polling and aborts the request in flight on unmount', async () => {
    getHealth.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderHook(() => useServiceHealth());
    const signal = getHealth.mock.calls[0][0] as AbortSignal;

    unmount();
    expect(signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS * 2);
    expect(getHealth).toHaveBeenCalledTimes(1);
  });
});
