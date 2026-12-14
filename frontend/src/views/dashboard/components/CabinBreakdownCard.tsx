import { useId } from 'react';
import type { CabinMetricsDTO } from '@skysworn/shared';
import { formatSeatTotal, OCCUPANCY_LABELS, OCCUPANCY_ORDER } from '../occupancyStates';
import { OccupancyBar } from './OccupancyBar';

export function CabinBreakdownCard({ name, counts }: { name: string; counts: CabinMetricsDTO }) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-sw-md border border-sw-border bg-sw-white p-4 shadow-sw-card sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="text-lg font-bold text-sw-charcoal">
          {name}
        </h3>
        <p className="text-sm tabular-nums text-sw-muted">{formatSeatTotal(counts.total)}</p>
      </div>
      <OccupancyBar label={name} counts={counts} />
      <dl className="grid grid-cols-3 gap-3">
        {OCCUPANCY_ORDER.map((state) => (
          <div key={state} className="flex flex-col gap-0.5">
            <dt className="text-xs font-semibold text-sw-muted">{OCCUPANCY_LABELS[state]}</dt>
            <dd
              data-testid={`cabin-${state}`}
              className="font-heading text-xl font-bold tabular-nums text-sw-charcoal"
            >
              {counts[state]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
