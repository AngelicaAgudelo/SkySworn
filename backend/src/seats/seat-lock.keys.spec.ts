import { flightIdFromLockKey, seatLockKey, seatLockPattern } from './seat-lock.keys';

describe('contrato de llaves de bloqueo (Q3)', () => {
  const flightId = '11111111-1111-4111-8111-111111111111';

  it('seatLockKey = seat-lock:{flightId}:{seatId}', () => {
    expect(seatLockKey(flightId, 'seat-1')).toBe(`seat-lock:${flightId}:seat-1`);
  });

  it('seatLockPattern cubre todos los asientos de un vuelo', () => {
    expect(seatLockPattern(flightId)).toBe(`seat-lock:${flightId}:*`);
  });

  it('flightIdFromLockKey extrae el vuelo o null si la llave no cumple el contrato', () => {
    expect(flightIdFromLockKey(`seat-lock:${flightId}:seat-1`)).toBe(flightId);
    expect(flightIdFromLockKey('otra:llave')).toBeNull();
  });

  it('rechaza ids que no son UUID para no construir patrones arbitrarios', () => {
    expect(() => seatLockPattern('*')).toThrow();
    expect(() => seatLockKey('abc', 'x')).toThrow();
  });
});
