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
