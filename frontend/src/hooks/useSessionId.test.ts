import { renderHook, waitFor } from '@testing-library/react';
import { hashSessionId } from '@skysworn/shared';
import { SESSION_ID_STORAGE_KEY, useSessionId } from './useSessionId';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('useSessionId', () => {
  afterEach(() => sessionStorage.clear());

  it('creates a UUID v4 for the tab and keeps it in sessionStorage', () => {
    const { result } = renderHook(() => useSessionId());

    expect(result.current.sessionId).toMatch(UUID_V4);
    expect(sessionStorage.getItem(SESSION_ID_STORAGE_KEY)).toBe(result.current.sessionId);
  });

  it('reuses the stored id after a reload (F5)', () => {
    const stored = '0f8e3b1c-6a2d-4c55-9e7a-2b1f4d6c8a90';
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, stored);

    const { result, rerender } = renderHook(() => useSessionId());
    rerender();

    expect(result.current.sessionId).toBe(stored);
  });

  it('replaces a stored value that is not a UUID v4', () => {
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, 'tampered');

    const { result } = renderHook(() => useSessionId());

    expect(result.current.sessionId).toMatch(UUID_V4);
    expect(sessionStorage.getItem(SESSION_ID_STORAGE_KEY)).toBe(result.current.sessionId);
  });

  it('exposes the public hash of the id once computed (Q2)', async () => {
    const { result } = renderHook(() => useSessionId());

    expect(result.current.sessionHash).toBeUndefined();
    await waitFor(() => expect(result.current.sessionHash).toBeDefined());
    expect(result.current.sessionHash).toBe(await hashSessionId(result.current.sessionId));
  });
});
