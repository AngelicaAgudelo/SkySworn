import type { OccupancySummaryDTO } from '@skysworn/shared';

const percentFormatter = new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** `66.7` → `66,7 %` with a narrow no-break space (Q14). */
export function formatPercent(value: number): string {
  return `${percentFormatter.format(value)}\u202F%`;
}

/** The complement of the active demand, so both rates add up to 100 on screen (R3). */
export function availableRate({
  total,
  activeDemandRate,
}: Pick<OccupancySummaryDTO, 'total' | 'activeDemandRate'>): number {
  if (total === 0) return 0;
  return Math.round((100 - activeDemandRate) * 10) / 10;
}
