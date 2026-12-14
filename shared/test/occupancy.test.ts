import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  computeOccupancyMetrics,
  SeatClass,
  SeatStatus,
  type CabinMetricsDTO,
  type DashboardSeatStateDTO,
  type FlightOccupancyMetricsDTO,
  type FlightStatus,
  type OccupancyFlightDTO,
  type OccupancySummaryDTO,
} from '../src';

type SeatInput = Parameters<typeof computeOccupancyMetrics>[0][number];

function seats(seatClass: SeatClass, status: SeatStatus, count: number): SeatInput[] {
  return Array.from({ length: count }, () => ({ seatClass, status }));
}

/** mulberry32: a seeded generator, so a failing case can be replayed. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ZERO: CabinMetricsDTO = { total: 0, available: 0, locked: 0, booked: 0 };

describe('computeOccupancyMetrics (HU4 spec §3, A2)', () => {
  it('counts every status globally and per cabin', () => {
    const metrics = computeOccupancyMetrics([
      ...seats(SeatClass.BUSINESS, SeatStatus.AVAILABLE, 3),
      ...seats(SeatClass.BUSINESS, SeatStatus.LOCKED, 2),
      ...seats(SeatClass.BUSINESS, SeatStatus.BOOKED, 1),
      ...seats(SeatClass.ECONOMY, SeatStatus.AVAILABLE, 10),
      ...seats(SeatClass.ECONOMY, SeatStatus.LOCKED, 1),
      ...seats(SeatClass.ECONOMY, SeatStatus.BOOKED, 3),
    ]);

    expect(metrics).toEqual({
      summary: {
        total: 20,
        available: 13,
        locked: 3,
        booked: 4,
        occupancyRate: 20,
        activeDemandRate: 35,
      },
      byCabin: {
        BUSINESS: { total: 6, available: 3, locked: 2, booked: 1 },
        ECONOMY: { total: 14, available: 10, locked: 1, booked: 3 },
      },
    });
  });

  it('rounds both rates to one decimal (1/3 → 33.3, 2/3 → 66.7)', () => {
    const metrics = computeOccupancyMetrics([
      ...seats(SeatClass.ECONOMY, SeatStatus.BOOKED, 1),
      ...seats(SeatClass.ECONOMY, SeatStatus.LOCKED, 1),
      ...seats(SeatClass.ECONOMY, SeatStatus.AVAILABLE, 1),
    ]);

    expect(metrics.summary.occupancyRate).toBe(33.3);
    expect(metrics.summary.activeDemandRate).toBe(66.7);
  });

  it('keeps exact halves and whole numbers as they are', () => {
    const metrics = computeOccupancyMetrics([
      ...seats(SeatClass.ECONOMY, SeatStatus.BOOKED, 1),
      ...seats(SeatClass.ECONOMY, SeatStatus.AVAILABLE, 7),
    ]);

    expect(metrics.summary.occupancyRate).toBe(12.5);
    expect(metrics.summary.activeDemandRate).toBe(12.5);
  });

  it('answers 100 for a sold-out flight', () => {
    const metrics = computeOccupancyMetrics(seats(SeatClass.BUSINESS, SeatStatus.BOOKED, 4));

    expect(metrics.summary.occupancyRate).toBe(100);
    expect(metrics.summary.activeDemandRate).toBe(100);
  });

  it('answers 0 rates and both cabins in zeros for a flight without seats', () => {
    expect(computeOccupancyMetrics([])).toEqual({
      summary: { ...ZERO, occupancyRate: 0, activeDemandRate: 0 },
      byCabin: { BUSINESS: ZERO, ECONOMY: ZERO },
    });
  });

  it('always returns both cabins, even when one has no seats', () => {
    const metrics = computeOccupancyMetrics(seats(SeatClass.ECONOMY, SeatStatus.AVAILABLE, 2));

    expect(metrics.byCabin.BUSINESS).toEqual(ZERO);
    expect(metrics.byCabin.ECONOMY).toEqual({ total: 2, available: 2, locked: 0, booked: 0 });
  });

  it('keeps available + locked + booked === total globally and per cabin (seeded random flights)', () => {
    const random = seeded(20261213);
    const classes = Object.values(SeatClass);
    const statuses = Object.values(SeatStatus);

    for (let run = 0; run < 200; run++) {
      const flight = Array.from({ length: Math.floor(random() * 200) }, () => ({
        seatClass: classes[Math.floor(random() * classes.length)],
        status: statuses[Math.floor(random() * statuses.length)],
      }));
      const { summary, byCabin } = computeOccupancyMetrics(flight);

      for (const counts of [summary, byCabin.BUSINESS, byCabin.ECONOMY]) {
        expect(counts.available + counts.locked + counts.booked).toBe(counts.total);
      }
      expect(byCabin.BUSINESS.total + byCabin.ECONOMY.total).toBe(flight.length);
      expect(summary.total).toBe(flight.length);
      expect(summary.occupancyRate).toBeGreaterThanOrEqual(0);
      expect(summary.activeDemandRate).toBeGreaterThanOrEqual(summary.occupancyRate);
      expect(summary.activeDemandRate).toBeLessThanOrEqual(100);
    }
  });

  it('does not mutate its input', () => {
    const input = Object.freeze(
      seats(SeatClass.ECONOMY, SeatStatus.LOCKED, 2).map((s) => Object.freeze(s)),
    );
    expect(() => computeOccupancyMetrics(input)).not.toThrow();
  });
});

describe('shared/types — occupancy DTOs (HU4 spec §4, Q3, Q4)', () => {
  it('DashboardSeatStateDTO uses seatClass and a nullable lockExpiresAt, without lockedBy', () => {
    expectTypeOf<DashboardSeatStateDTO>().toEqualTypeOf<{
      id: string;
      seatNumber: string;
      seatClass: SeatClass;
      status: SeatStatus;
      lockExpiresAt: string | null;
    }>();
  });

  it('CabinMetricsDTO and OccupancySummaryDTO carry the counts and the rates', () => {
    expectTypeOf<CabinMetricsDTO>().toEqualTypeOf<{
      total: number;
      available: number;
      locked: number;
      booked: number;
    }>();
    expectTypeOf<OccupancySummaryDTO>().toEqualTypeOf<{
      total: number;
      available: number;
      locked: number;
      booked: number;
      occupancyRate: number;
      activeDemandRate: number;
    }>();
  });

  it('FlightOccupancyMetricsDTO has the flight, summary, byCabin, seats and serverTime', () => {
    expectTypeOf<OccupancyFlightDTO>().toEqualTypeOf<{
      id: string;
      flightNumber: string;
      origin: string;
      destination: string;
      departureTime: string;
      arrivalTime: string;
      status: FlightStatus;
    }>();
    expectTypeOf<FlightOccupancyMetricsDTO>().toEqualTypeOf<{
      flight: OccupancyFlightDTO;
      summary: OccupancySummaryDTO;
      byCabin: Record<SeatClass, CabinMetricsDTO>;
      seats: DashboardSeatStateDTO[];
      serverTime: string;
    }>();
  });
});
