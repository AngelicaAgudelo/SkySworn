import { useEffect, useState } from 'react';
import { serverNow } from '../../../services/serverClock';

const URGENT_MS = 60_000;

function remainingMs(expiresAt: string): number {
  return Math.max(0, Date.parse(expiresAt) - serverNow());
}

function formatMmSs(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export interface LockCountdownProps {
  /** ISO 8601, on the server clock. */
  expiresAt: string;
}

/** Time left on the server clock (D6), red in the last minute (spec §5). */
export function LockCountdown({ expiresAt }: LockCountdownProps) {
  const [, setTick] = useState(0);
  const remaining = remainingMs(expiresAt);

  // Re-renders right when the shown second changes, not on a fixed 1 s grid.
  useEffect(() => {
    if (remaining === 0) return;
    const timer = setTimeout(() => setTick((n) => n + 1), remaining % 1000 || 1000);
    return () => clearTimeout(timer);
  });

  const urgent = remaining < URGENT_MS;
  return (
    <p
      data-testid="lock-countdown"
      data-urgent={urgent || undefined}
      className="flex items-baseline justify-between gap-4 text-sm text-sw-charcoal"
    >
      Tiempo restante{' '}
      <span
        role="timer"
        className={`font-heading text-lg font-bold tabular-nums ${urgent ? 'text-sw-red' : 'text-sw-charcoal'}`}
      >
        {formatMmSs(remaining)}
      </span>
    </p>
  );
}
