import {
  SeatClass,
  SeatStatus,
  type CabinMetricsDTO,
  type FlightOccupancyMetricsDTO,
  type OccupancySummaryDTO,
} from './types';

export interface OccupancySeat {
  seatClass: SeatClass;
  status: SeatStatus;
}

export type OccupancyMetrics = Pick<FlightOccupancyMetricsDTO, 'summary' | 'byCabin'>;

const COUNT_KEY = {
  [SeatStatus.AVAILABLE]: 'available',
  [SeatStatus.LOCKED]: 'locked',
  [SeatStatus.BOOKED]: 'booked',
} as const satisfies Record<SeatStatus, keyof CabinMetricsDTO>;

function emptyCounts(): CabinMetricsDTO {
  return { total: 0, available: 0, locked: 0, booked: 0 };
}

/** Percentage of `part` over `total` with one decimal; `0` for an empty flight. */
function rate(part: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((part / total) * 100 * 10) / 10;
}

/**
 * The one occupancy formula, shared by the API and the dashboard (HU4 spec §3): every seat
 * lands in exactly one count, so `available + locked + booked === total` holds by construction.
 */
export function computeOccupancyMetrics(seats: readonly OccupancySeat[]): OccupancyMetrics {
  const total = emptyCounts();
  const byCabin: Record<SeatClass, CabinMetricsDTO> = {
    [SeatClass.BUSINESS]: emptyCounts(),
    [SeatClass.ECONOMY]: emptyCounts(),
  };

  for (const { seatClass, status } of seats) {
    const key = COUNT_KEY[status];
    for (const counts of [total, byCabin[seatClass]]) {
      counts.total += 1;
      counts[key] += 1;
    }
  }

  const summary: OccupancySummaryDTO = {
    ...total,
    occupancyRate: rate(total.booked, total.total),
    activeDemandRate: rate(total.booked + total.locked, total.total),
  };
  return { summary, byCabin };
}
