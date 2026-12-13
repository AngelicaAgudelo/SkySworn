import type { FlightStatus } from './types';

/** Emitted internally (EventEmitter2) and over Socket.io after a status change is persisted. */
export const FLIGHT_STATUS_CHANGED = 'flight.status_changed' as const;

export const FLIGHTS_FEED_ROOM = 'flights:feed' as const;

/** Client → server: join or leave FLIGHTS_FEED_ROOM. The server acknowledges with `true`. */
export const FLIGHTS_SUBSCRIBE = 'flights:subscribe' as const;
export const FLIGHTS_UNSUBSCRIBE = 'flights:unsubscribe' as const;

export interface FlightStatusChangedPayload {
  flightId: string;
  status: FlightStatus;
  /** ISO 8601. */
  updatedAt: string;
}

/** Emitted internally after a new seat lock; S5 forwards it to the `flight:{flightId}` room. */
export const SEAT_LOCKED = 'seat.locked' as const;

export interface SeatLockedPayload {
  flightId: string;
  seatId: string;
  /** `hashSessionId` of the holder (Q2). */
  lockedBy: string;
  /** ISO 8601. */
  lockExpiresAt: string;
}

/** Emitted internally when a lock ends; S5 forwards it to the `flight:{flightId}` room. */
export const SEAT_RELEASED = 'seat.released' as const;

export const SeatReleaseReason = Object.freeze({
  MANUAL: 'MANUAL',
  EXPIRED: 'EXPIRED',
} as const);
export type SeatReleaseReason = (typeof SeatReleaseReason)[keyof typeof SeatReleaseReason];

export interface SeatReleasedPayload {
  flightId: string;
  seatId: string;
  reason: SeatReleaseReason;
}
