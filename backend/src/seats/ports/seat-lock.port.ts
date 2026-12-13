export const SEAT_LOCK_PORT = Symbol('SEAT_LOCK_PORT');

export interface ActiveSeatLock {
  seatId: string;
  sessionId: string;
  /** ISO 8601. */
  expiresAt: string;
}

export interface AcquireLockRequest {
  flightId: string;
  seatId: string;
  sessionId: string;
  /** Seats the session may hold on the flight, already capped by the caller. */
  maxSeats: number;
  ttlSeconds: number;
}

/**
 * ALREADY_HELD returns the session's current lock unchanged (Q9); TAKEN means another
 * session holds the seat; LIMIT_REACHED means the session already holds `maxSeats` seats.
 */
export type AcquireLockResult =
  | { outcome: 'ACQUIRED' | 'ALREADY_HELD'; lock: ActiveSeatLock }
  | { outcome: 'TAKEN' }
  | { outcome: 'LIMIT_REACHED' };

export interface ReleaseLockRequest {
  flightId: string;
  seatId: string;
  sessionId: string;
}

/** NOT_OWNER means another session holds the seat; NOT_FOUND means no active lock. */
export type ReleaseLockOutcome = 'RELEASED' | 'NOT_OWNER' | 'NOT_FOUND';

/** Every method rejects with SeatLockUnavailableError when the store cannot be reached. */
export interface SeatLockPort {
  /** Every requested id is in the map (0 when it has no locks); an empty list skips the store. */
  countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>>;

  /** Locks of one flight whose `expiresAt` is still in the future (Q10). */
  getFlightLocks(flightId: string): Promise<ActiveSeatLock[]>;

  /** One atomic step: cap check, `SET NX EX`, session index and expirations index (Q4). */
  acquireLock(request: AcquireLockRequest): Promise<AcquireLockResult>;

  /** One atomic step: ownership check, then the lock and both indexes go away. */
  releaseLock(request: ReleaseLockRequest): Promise<ReleaseLockOutcome>;

  /** Active locks one session holds on one flight. */
  getSessionLocks(flightId: string, sessionId: string): Promise<ActiveSeatLock[]>;
}
