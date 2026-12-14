import type { CabinMetricsDTO } from '@skysworn/shared';
import { describeCounts, OCCUPANCY_FILL, OCCUPANCY_ORDER } from '../occupancyStates';

/** One segment per state with seats, booked → locked → available; the track shows when empty. */
export function OccupancyBar({ label, counts }: { label: string; counts: CabinMetricsDTO }) {
  return (
    <div
      role="img"
      aria-label={`${label}: ${describeCounts(counts)}`}
      className="flex h-3 w-full overflow-hidden rounded-sw-pill border border-sw-border bg-sw-ivory"
    >
      {counts.total > 0 &&
        OCCUPANCY_ORDER.filter((state) => counts[state] > 0).map((state) => (
          <span
            key={state}
            data-segment={state}
            className={`h-full ${OCCUPANCY_FILL[state]}`}
            style={{ width: `${(counts[state] / counts.total) * 100}%` }}
          />
        ))}
    </div>
  );
}
