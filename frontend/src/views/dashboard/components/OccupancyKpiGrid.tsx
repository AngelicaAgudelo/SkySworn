import type { ReactNode } from 'react';
import type { OccupancySummaryDTO } from '@skysworn/shared';
import { availableRate, formatPercent } from '../format';
import { formatSeatTotal, OCCUPANCY_LABELS, type OccupancyState } from '../occupancyStates';
import { OccupancyBar } from './OccupancyBar';
import { OccupancySwatch } from './OccupancySwatch';

export type KpiCard = 'available' | 'locked' | 'booked' | 'occupancy' | 'demand';

/** A changed card rings briefly; the ring fades only where motion is welcome (Q16). */
function cardProps(card: KpiCard, highlighted: ReadonlySet<string>) {
  const on = highlighted.has(card);
  return {
    'data-testid': `kpi-${card}`,
    'data-highlighted': on || undefined,
    className: `flex flex-col gap-2 rounded-sw-md border bg-sw-white p-4 shadow-sw-card motion-safe:transition-[border-color,box-shadow] motion-safe:duration-500 ${
      on ? 'border-sw-orange ring-2 ring-sw-orange' : 'border-sw-border ring-0'
    }`,
  };
}
const LABEL = 'inline-flex items-center gap-2 text-sm font-semibold text-sw-muted';
const VALUE = 'font-heading text-3xl font-bold tabular-nums';

function CountCard({
  state,
  count,
  highlighted,
  children,
}: {
  state: OccupancyState;
  count: number;
  highlighted: ReadonlySet<string>;
  children?: ReactNode;
}) {
  return (
    <div {...cardProps(state, highlighted)}>
      <p className={LABEL}>
        <OccupancySwatch state={state} />
        {OCCUPANCY_LABELS[state]}
      </p>
      <p className="flex items-baseline gap-2">
        <span data-testid="kpi-count" className={`${VALUE} text-sw-charcoal`}>
          {count}
        </span>
        {children}
      </p>
    </div>
  );
}

export function OccupancyKpiGrid({
  summary,
  highlighted,
}: {
  summary: OccupancySummaryDTO;
  highlighted: ReadonlySet<string>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <CountCard state="available" count={summary.available} highlighted={highlighted}>
          <span className="text-sm font-semibold tabular-nums text-sw-muted">
            {formatPercent(availableRate(summary))}
          </span>
        </CountCard>
        <CountCard state="locked" count={summary.locked} highlighted={highlighted} />
        <CountCard state="booked" count={summary.booked} highlighted={highlighted} />
        <div {...cardProps('occupancy', highlighted)}>
          <p className={LABEL}>Ocupación confirmada</p>
          <p className={`${VALUE} text-sw-red`}>{formatPercent(summary.occupancyRate)}</p>
        </div>
      </div>
      {/* The bar shows booked + locked, so it sits with the active demand on its own row. */}
      <div {...cardProps('demand', highlighted)}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="inline-flex items-baseline gap-2 text-sm font-semibold text-sw-muted">
            Demanda activa
            <span className="font-heading text-xl font-bold tabular-nums text-sw-charcoal">
              {formatPercent(summary.activeDemandRate)}
            </span>
          </p>
          <p className="text-sm tabular-nums text-sw-muted">{formatSeatTotal(summary.total)}</p>
        </div>
        <OccupancyBar label="Ocupación total" counts={summary} />
      </div>
    </div>
  );
}
