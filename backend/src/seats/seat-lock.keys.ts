/**
 * Redis contract for temporary seat locks (spec §4, decision Q1):
 *
 *   lock:flight:{flightId}:seat:{seatId}    value `{ sessionId, expiresAt }`, TTL = lock duration
 *   session_locks:{flightId}:{sessionId}    Set of the seatIds a session holds on a flight
 *   locks:expirations                       Sorted Set, member `{flightId}:{seatId}`, score = expiry
 *   locks:holders                           Hash, field `{flightId}:{seatId}`, value = sessionId (D2)
 *
 * The holders hash outlives the lock key, so the expiration worker knows which session index
 * to clean once Redis has dropped the expired lock.
 */
export const EXPIRATIONS_KEY = 'locks:expirations';
export const HOLDERS_KEY = 'locks:holders';
export const LOCK_KEY_PREFIX = 'lock:flight:';
export const SESSION_LOCKS_PREFIX = 'session_locks:';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, name: string): void {
  // Keeps glob characters (`*`, `?`, `[`) out of keys and SCAN patterns.
  if (!UUID.test(value)) throw new Error(`Invalid ${name} for a seat lock key`);
}

export function flightLockKeyPrefix(flightId: string): string {
  assertUuid(flightId, 'flightId');
  return `${LOCK_KEY_PREFIX}${flightId}:seat:`;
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
  return `${SESSION_LOCKS_PREFIX}${flightId}:${sessionId}`;
}
