import type { CabinMetricsDTO } from '@skysworn/shared';
import type { SeatAppearance } from '../seats/seatAppearance';
import { APPEARANCE_FILL, APPEARANCE_STYLES } from '../seats/components/seatStyles';

export type OccupancyState = 'booked' | 'locked' | 'available';

/** Bars, legends and labels always follow this order (Q15). */
export const OCCUPANCY_ORDER: readonly OccupancyState[] = ['booked', 'locked', 'available'];

// A dashboard has no session of its own, so every lock looks like another passenger's (R1).
const APPEARANCE: Record<OccupancyState, SeatAppearance> = {
  booked: 'booked',
  locked: 'other',
  available: 'available',
};

export const OCCUPANCY_FILL: Record<OccupancyState, string> = {
  booked: APPEARANCE_FILL[APPEARANCE.booked],
  locked: APPEARANCE_FILL[APPEARANCE.locked],
  available: APPEARANCE_FILL[APPEARANCE.available],
};

export const OCCUPANCY_SWATCH: Record<OccupancyState, string> = {
  booked: APPEARANCE_STYLES[APPEARANCE.booked],
  locked: APPEARANCE_STYLES[APPEARANCE.locked],
  available: APPEARANCE_STYLES[APPEARANCE.available],
};

export const OCCUPANCY_LABELS: Record<OccupancyState, string> = {
  booked: 'Ocupados',
  locked: 'Bloqueados',
  available: 'Disponibles',
};

const NOUNS: Record<OccupancyState, [singular: string, plural: string]> = {
  booked: ['ocupado', 'ocupados'],
  locked: ['bloqueado', 'bloqueados'],
  available: ['disponible', 'disponibles'],
};

function countOf(n: number, [singular, plural]: [string, string]): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** e.g. `5 ocupados, 2 bloqueados y 11 disponibles de 18 asientos`. */
export function describeCounts(counts: CabinMetricsDTO): string {
  const [booked, locked, available] = OCCUPANCY_ORDER.map((state) =>
    countOf(counts[state], NOUNS[state]),
  );
  return `${booked}, ${locked} y ${available} de ${formatSeatTotal(counts.total)}`;
}

export function formatSeatTotal(total: number): string {
  return countOf(total, ['asiento', 'asientos']);
}
