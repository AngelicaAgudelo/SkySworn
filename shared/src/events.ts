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

/** Emitted internally after a new seat lock and forwarded to the `flight:{flightId}` room. */
export const SEAT_LOCKED = 'seat.locked' as const;

export interface SeatLockedPayload {
  flightId: string;
  seatId: string;
  /** `hashSessionId` of the holder (Q2). */
  lockedBy: string;
  /** ISO 8601. */
  lockExpiresAt: string;
}

/** Emitted internally when a lock ends and forwarded to the `flight:{flightId}` room. */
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

/**
 * Client → server: join or leave `flightRoom(flightId)`. The server acknowledges with `true`,
 * or `false` when `flightId` is not a UUID v4. A socket is in at most one flight room.
 */
export const FLIGHT_JOIN = 'flight.join' as const;
export const FLIGHT_LEAVE = 'flight.leave' as const;

export interface FlightRoomRequest {
  flightId: string;
}

/** Receives `seat.locked`, `seat.released` and `flight.status_changed` for one flight. */
export function flightRoom(flightId: string): string {
  return `flight:${flightId}`;
}

/** Emitted internally after any lock change and forwarded to FLIGHTS_FEED_ROOM (A1). */
export const FLIGHT_AVAILABILITY_CHANGED = 'flight.availability_changed' as const;

export interface FlightAvailabilityChangedPayload {
  flightId: string;
  /** Total seats minus BOOKED minus active locks. */
  availableSeats: number;
}

/** Emitted internally after a booking commits and forwarded to the `flight:{flightId}` room. */
export const SEAT_BOOKED = 'seat.booked' as const;

export interface SeatBookedPayload {
  flightId: string;
  seatIds: string[];
}
