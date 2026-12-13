/**
 * Redis contract for temporary seat locks (spec §4, decision Q1):
 *
 *   lock:flight:{flightId}:seat:{seatId}    value `{ sessionId, expiresAt }`, TTL = lock duration
 *   session_locks:{flightId}:{sessionId}    Set of the seatIds a session holds on a flight
 *   locks:expirations                       Sorted Set, member `{flightId}:{seatId}`, score = expiry
 */
export const EXPIRATIONS_KEY = 'locks:expirations';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, name: string): void {
  // Keeps glob characters (`*`, `?`, `[`) out of keys and SCAN patterns.
  if (!UUID.test(value)) throw new Error(`Invalid ${name} for a seat lock key`);
}

export function flightLockKeyPrefix(flightId: string): string {
  assertUuid(flightId, 'flightId');
  return `lock:flight:${flightId}:seat:`;
}

export function lockKey(flightId: string, seatId: string): string {
  assertUuid(seatId, 'seatId');
  return `${flightLockKeyPrefix(flightId)}${seatId}`;
}

export function flightLocksPattern(flightId: string): string {
  return `${flightLockKeyPrefix(flightId)}*`;
}

export function expirationMember(flightId: string, seatId: string): string {
  assertUuid(flightId, 'flightId');
  assertUuid(seatId, 'seatId');
  return `${flightId}:${seatId}`;
}

export function sessionLocksKey(flightId: string, sessionId: string): string {
  assertUuid(flightId, 'flightId');
  assertUuid(sessionId, 'sessionId');
  return `session_locks:${flightId}:${sessionId}`;
}
