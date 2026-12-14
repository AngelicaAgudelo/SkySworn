import { useEffect, useState } from 'react';
import { getHealth } from '../services/health.service';

export type ServiceHealth = 'checking' | 'up' | 'down';

/** 4 requests a minute, well under the global throttle. */
export const HEALTH_POLL_MS = 15_000;

/**
 * The current health of the API and its dependencies, not the one seen at mount: it polls while
 * the tab is visible and checks again as soon as the tab returns or the browser is back online.
 */
export function useServiceHealth(): ServiceHealth {
  const [health, setHealth] = useState<ServiceHealth>('checking');

  useEffect(() => {
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = () => {
      clearTimeout(timer);
      controller?.abort();
      const current = new AbortController();
      controller = current;
      getHealth(current.signal)
        .then((res) => res.status === 'ok')
        .catch(() => false)
        .then((ok) => {
          if (current.signal.aborted) return;
          setHealth(ok ? 'up' : 'down');
          if (document.visibilityState === 'visible') timer = setTimeout(check, HEALTH_POLL_MS);
        });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') return check();
      clearTimeout(timer);
    };

    check();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', check);
    return () => {
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', check);
    };
  }, []);

  return health;
}
