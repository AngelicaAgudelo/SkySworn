export const SEAT_LOCK_PORT = Symbol('SEAT_LOCK_PORT');

export interface SeatLockPort {
  /**
   * Every requested id is in the map (0 when it has no locks); an empty list skips the store.
   * Rejects with SeatLockUnavailableError when the store cannot be reached.
   */
  countActiveLocks(flightIds: readonly string[]): Promise<Map<string, number>>;
}
