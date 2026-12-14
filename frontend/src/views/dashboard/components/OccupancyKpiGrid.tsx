import type { ReactNode } from 'react';
import type { OccupancySummaryDTO } from '@skysworn/shared';
import { availableRate, formatPercent } from '../format';
import { OCCUPANCY_LABELS, type OccupancyState } from '../occupancyStates';
import { OccupancyBar } from './OccupancyBar';
import { OccupancySwatch } from './OccupancySwatch';

const CARD =
  'flex flex-col gap-2 rounded-sw-md border border-sw-border bg-sw-white p-4 shadow-sw-card';
const LABEL = 'inline-flex items-center gap-2 text-sm font-semibold text-sw-muted';
const VALUE = 'font-heading text-3xl font-bold tabular-nums';

function CountCard({
  state,
  count,
  children,
}: {
  state: OccupancyState;
  count: number;
  children?: ReactNode;
}) {
  return (
    <div data-testid={`kpi-${state}`} className={CARD}>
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

export function OccupancyKpiGrid({ summary }: { summary: OccupancySummaryDTO }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      <CountCard state="available" count={summary.available}>
        <span className="text-sm font-semibold tabular-nums text-sw-muted">
          {formatPercent(availableRate(summary))}
        </span>
      </CountCard>
      <CountCard state="locked" count={summary.locked} />
      <CountCard state="booked" count={summary.booked} />
      <div data-testid="kpi-occupancy" className={CARD}>
        <p className={LABEL}>Ocupación confirmada</p>
        <p className={`${VALUE} text-sw-red`}>{formatPercent(summary.occupancyRate)}</p>
        <p className="text-sm text-sw-muted">
          Demanda activa{' '}
          <span className="font-semibold tabular-nums text-sw-charcoal">
            {formatPercent(summary.activeDemandRate)}
          </span>
        </p>
        <OccupancyBar label="Ocupación total" counts={summary} />
      </div>
    </div>
  );
}
