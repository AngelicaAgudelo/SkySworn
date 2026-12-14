import {
  computeOccupancyMetrics,
  FLIGHT_STATUS_CHANGED,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  SeatReleaseReason,
  SeatStatus,
  type FlightOccupancyMetricsDTO,
  type FlightStatusChangedPayload,
  type OccupancyFlightDTO,
  type OccupancyMetrics,
  type SeatBookedPayload,
  type SeatClass,
  type SeatLockedPayload,
  type SeatReleasedPayload,
} from '@skysworn/shared';
import { STATUS_LABELS } from '../../components/ui/statusLabels';

/** One seat of the live dashboard (A6). Never the lock holder (Q2). */
export interface DashboardSeat {
  id: string;
  seatNumber: string;
  seatClass: SeatClass;
  status: SeatStatus;
  /** Epoch ms on the server clock; `null` unless LOCKED (Q4). */
  lockExpiresAt: number | null;
}

export interface DashboardSnapshot {
  flight: OccupancyFlightDTO;
  seats: ReadonlyMap<string, DashboardSeat>;
}

/**
 * What an event did: the same `snapshot` and no messages when it changed nothing (Q6), so a
 * repeated or stale event is a no-op and only real changes reach the feed.
 */
export interface Applied {
  snapshot: DashboardSnapshot;
  messages: readonly string[];
}

export type DashboardEvent =
  | { type: typeof SEAT_LOCKED; payload: SeatLockedPayload }
  | { type: typeof SEAT_RELEASED; payload: SeatReleasedPayload }
  | { type: typeof SEAT_BOOKED; payload: SeatBookedPayload }
  | { type: typeof FLIGHT_STATUS_CHANGED; payload: FlightStatusChangedPayload };

export interface FeedEntry {
  id: number;
  /** Epoch ms on the server clock. */
  at: number;
  text: string;
}

export const FEED_LIMIT = 20;

const RELEASE_TEXT: Record<SeatReleaseReason, string> = {
  [SeatReleaseReason.MANUAL]: 'liberado manualmente',
  [SeatReleaseReason.EXPIRED]: 'liberado por tiempo expirado',
};

const unchanged = (snapshot: DashboardSnapshot): Applied => ({ snapshot, messages: [] });

/** `2C` before `10A`: by row as a number, then by column. */
function bySeatNumber(a: DashboardSeat, b: DashboardSeat): number {
  return (
    parseInt(a.seatNumber, 10) - parseInt(b.seatNumber, 10) ||
    a.seatNumber.localeCompare(b.seatNumber)
  );
}

function withSeats(
  snapshot: DashboardSnapshot,
  changed: readonly DashboardSeat[],
): DashboardSnapshot {
  const seats = new Map(snapshot.seats);
  for (const seat of changed) seats.set(seat.id, seat);
  return { ...snapshot, seats };
}

function seatOf(snapshot: DashboardSnapshot, flightId: string, seatId: string) {
  if (flightId !== snapshot.flight.id) return undefined;
  return snapshot.seats.get(seatId);
}

export function snapshotFromMetrics(metrics: FlightOccupancyMetricsDTO): DashboardSnapshot {
  const seats = new Map<string, DashboardSeat>();
  for (const { id, seatNumber, seatClass, status, lockExpiresAt } of metrics.seats) {
    seats.set(id, {
      id,
      seatNumber,
      seatClass,
      status,
      lockExpiresAt: lockExpiresAt === null ? null : Date.parse(lockExpiresAt),
    });
  }
  return { flight: metrics.flight, seats };
}

/** The KPIs and the cabin breakdown, with the API's own formula (spec §7). */
export function occupancyOf(snapshot: DashboardSnapshot): OccupancyMetrics {
  return computeOccupancyMetrics([...snapshot.seats.values()]);
}

export function applyLocked(snapshot: DashboardSnapshot, payload: SeatLockedPayload): Applied {
  const seat = seatOf(snapshot, payload.flightId, payload.seatId);
  if (!seat || seat.status === SeatStatus.BOOKED) return unchanged(snapshot);
  const lockExpiresAt = Date.parse(payload.lockExpiresAt);
  if (seat.status === SeatStatus.LOCKED && seat.lockExpiresAt === lockExpiresAt) {
    return unchanged(snapshot);
  }
  const next = withSeats(snapshot, [{ ...seat, status: SeatStatus.LOCKED, lockExpiresAt }]);
  if (seat.status === SeatStatus.LOCKED) return { snapshot: next, messages: [] };
  return { snapshot: next, messages: [`Asiento ${seat.seatNumber} bloqueado`] };
}

export function applyReleased(snapshot: DashboardSnapshot, payload: SeatReleasedPayload): Applied {
  const seat = seatOf(snapshot, payload.flightId, payload.seatId);
  // A release never revives a BOOKED seat (spec §3), and a free seat has nothing to release.
  if (seat?.status !== SeatStatus.LOCKED) return unchanged(snapshot);
  return {
    snapshot: withSeats(snapshot, [{ ...seat, status: SeatStatus.AVAILABLE, lockExpiresAt: null }]),
    messages: [`Asiento ${seat.seatNumber} ${RELEASE_TEXT[payload.reason]}`],
  };
}

export function applyBooked(snapshot: DashboardSnapshot, payload: SeatBookedPayload): Applied {
  if (payload.flightId !== snapshot.flight.id) return unchanged(snapshot);
  const changed = payload.seatIds
    .map((id) => snapshot.seats.get(id))
    .filter((seat): seat is DashboardSeat => !!seat && seat.status !== SeatStatus.BOOKED)
    .sort(bySeatNumber);
  if (changed.length === 0) return unchanged(snapshot);

  const numbers = changed.map((seat) => seat.seatNumber).join(', ');
  return {
    snapshot: withSeats(
      snapshot,
      changed.map((seat) => ({ ...seat, status: SeatStatus.BOOKED, lockExpiresAt: null })),
    ),
    messages: [
      changed.length === 1 ? `Asiento ${numbers} confirmado` : `Asientos ${numbers} confirmados`,
    ],
  };
}

export function applyStatusChanged(
  snapshot: DashboardSnapshot,
  payload: FlightStatusChangedPayload,
): Applied {
  const { flight } = snapshot;
  if (payload.flightId !== flight.id || payload.status === flight.status) {
    return unchanged(snapshot);
  }
  return {
    snapshot: { ...snapshot, flight: { ...flight, status: payload.status } },
    messages: [`Vuelo marcado como ${STATUS_LABELS[payload.status]}`],
  };
}

export function applyEvent(snapshot: DashboardSnapshot, event: DashboardEvent): Applied {
  switch (event.type) {
    case SEAT_LOCKED:
      return applyLocked(snapshot, event.payload);
    case SEAT_RELEASED:
      return applyReleased(snapshot, event.payload);
    case SEAT_BOOKED:
      return applyBooked(snapshot, event.payload);
    case FLIGHT_STATUS_CHANGED:
      return applyStatusChanged(snapshot, event.payload);
  }
}

/** The earliest lock expiry, to schedule the local release (Q4); `null` with no lock. */
export function nextLockExpiry(snapshot: DashboardSnapshot): number | null {
  let earliest: number | null = null;
  for (const { lockExpiresAt } of snapshot.seats.values()) {
    if (lockExpiresAt !== null && (earliest === null || lockExpiresAt < earliest)) {
      earliest = lockExpiresAt;
    }
  }
  return earliest;
}

/**
 * Frees every lock due by `now` (server clock) as EXPIRED, without waiting for the worker (Q4).
 * Its own `seat.released` EXPIRED then finds the seat free and changes nothing (A8).
 */
export function expireLocks(snapshot: DashboardSnapshot, now: number): Applied {
  const due = [...snapshot.seats.values()]
    .filter((seat) => seat.lockExpiresAt !== null && seat.lockExpiresAt <= now)
    .sort(bySeatNumber);
  if (due.length === 0) return unchanged(snapshot);
  return {
    snapshot: withSeats(
      snapshot,
      due.map((seat) => ({ ...seat, status: SeatStatus.AVAILABLE, lockExpiresAt: null })),
    ),
    messages: due.map(
      (seat) => `Asiento ${seat.seatNumber} ${RELEASE_TEXT[SeatReleaseReason.EXPIRED]}`,
    ),
  };
}

/** Adds `messages` in order, newest first, keeping the FEED_LIMIT newest entries. */
export function pushFeed(
  feed: readonly FeedEntry[],
  messages: readonly string[],
  at: number,
): readonly FeedEntry[] {
  if (messages.length === 0) return feed;
  const lastId = feed[0]?.id ?? 0;
  const added = messages.map((text, i) => ({ id: lastId + i + 1, at, text })).reverse();
  return [...added, ...feed].slice(0, FEED_LIMIT);
}
