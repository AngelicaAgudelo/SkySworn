export const SEAT_LOCK_PORT = Symbol('SEAT_LOCK_PORT');

export interface ActiveSeatLock {
  seatId: string;
  sessionId: string;
  /** ISO 8601. */
  expiresAt: string;
}

/** Every method rejects with SeatLockUnavailableError when the store cannot be reached. */
export interface SeatLockPort {
  /** Every requested id is in the map (0 when it has no locks); an empty list skips the store. */
  countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>>;

  /** Locks of one flight whose `expiresAt` is still in the future (Q10). */
  getFlightLocks(flightId: string): Promise<ActiveSeatLock[]>;
}
