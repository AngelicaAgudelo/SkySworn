/**
 * Contrato de llaves de bloqueo temporal de asientos en Redis (decisión Q3, provisional
 * hasta el Objetivo 2):
 *
 *   seat-lock:{flightId}:{seatId}   (valor: id de sesión; TTL = duración del bloqueo)
 *
 * El Objetivo 1 solo las lee para descontarlas de `availableSeats`.
 */
export const SEAT_LOCK_PREFIX = 'seat-lock';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^seat-lock:([0-9a-f-]{36}):.+$/i;

function assertFlightId(flightId: string): void {
  // Evita construir patrones de SCAN arbitrarios (`*`, `?`, `[`…).
  if (!UUID.test(flightId)) throw new Error('flightId inválido para una llave de bloqueo');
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
