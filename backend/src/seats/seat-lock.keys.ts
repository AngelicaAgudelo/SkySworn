/**
 * Redis contract for temporary seat locks (decision Q3, provisional until Objective 2):
 *
 *   seat-lock:{flightId}:{seatId}   (value: session id; TTL = lock duration)
 *
 * Objective 1 only reads them to subtract them from `availableSeats`.
 */
export const SEAT_LOCK_PREFIX = 'seat-lock';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^seat-lock:([0-9a-f-]{36}):.+$/i;

function assertFlightId(flightId: string): void {
  // Prevents building arbitrary SCAN patterns (`*`, `?`, `[`…).
  if (!UUID.test(flightId)) throw new Error('Invalid flightId for a seat lock key');
}

export function seatLockKey(flightId: string, seatId: string): string {
  assertFlightId(flightId);
  return `${SEAT_LOCK_PREFIX}:${flightId}:${seatId}`;
}

export function seatLockPattern(flightId: string): string {
  assertFlightId(flightId);
  return `${SEAT_LOCK_PREFIX}:${flightId}:*`;
}

export function flightIdFromLockKey(key: string): string | null {
  return KEY.exec(key)?.[1] ?? null;
}
