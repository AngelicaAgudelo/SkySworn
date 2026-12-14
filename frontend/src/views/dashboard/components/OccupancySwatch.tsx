import { OCCUPANCY_SWATCH, type OccupancyState } from '../occupancyStates';

export function OccupancySwatch({ state }: { state: OccupancyState }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-3 w-3 shrink-0 rounded-sw-sm border ${OCCUPANCY_SWATCH[state]}`}
    />
  );
}
