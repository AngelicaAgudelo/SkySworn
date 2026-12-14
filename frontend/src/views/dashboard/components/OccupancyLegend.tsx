import { OCCUPANCY_LABELS, OCCUPANCY_ORDER } from '../occupancyStates';
import { OccupancySwatch } from './OccupancySwatch';

export function OccupancyLegend() {
  return (
    <ul
      aria-label="Leyenda de ocupación"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-sw-charcoal"
    >
      {OCCUPANCY_ORDER.map((state) => (
        <li key={state} className="inline-flex items-center gap-2">
          <OccupancySwatch state={state} />
          {OCCUPANCY_LABELS[state]}
        </li>
      ))}
    </ul>
  );
}
