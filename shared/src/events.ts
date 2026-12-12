import type { FlightStatus } from './types';

/** Evento interno (EventEmitter2) y de Socket.io emitido tras persistir un cambio de estado. */
export const FLIGHT_STATUS_CHANGED = 'flight.status_changed' as const;

/** Sala global de catálogo a la que se suscribe la vista de vuelos. */
export const FLIGHTS_FEED_ROOM = 'flights:feed' as const;

export interface FlightStatusChangedPayload {
  flightId: string;
  status: FlightStatus;
  /** ISO 8601. */
  updatedAt: string;
}
