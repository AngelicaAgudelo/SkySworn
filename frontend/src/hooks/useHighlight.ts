import { useCallback, useEffect, useRef, useState } from 'react';

/** Ids marked by `highlight` stay in the set for `durationMs`; a repeat restarts the time. */
export function useHighlight(durationMs: number) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const highlight = useCallback(
    (id: string) => {
      clearTimeout(timers.current.get(id));
      setIds((current) => new Set(current).add(id));
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          setIds((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
        }, durationMs),
      );
    },
    [durationMs],
  );

  return { highlightedIds: ids, highlight };
}
