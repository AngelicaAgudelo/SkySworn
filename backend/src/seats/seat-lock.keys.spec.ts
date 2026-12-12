import { flightIdFromLockKey, seatLockKey, seatLockPattern } from './seat-lock.keys';

describe('seat lock key contract (Q3)', () => {
  const flightId = '11111111-1111-4111-8111-111111111111';

  it('seatLockKey = seat-lock:{flightId}:{seatId}', () => {
    expect(seatLockKey(flightId, 'seat-1')).toBe(`seat-lock:${flightId}:seat-1`);
  });

  it('seatLockPattern matches every seat of a flight', () => {
    expect(seatLockPattern(flightId)).toBe(`seat-lock:${flightId}:*`);
  });

  it('flightIdFromLockKey returns the flight, or null when the key breaks the contract', () => {
    expect(flightIdFromLockKey(`seat-lock:${flightId}:seat-1`)).toBe(flightId);
    expect(flightIdFromLockKey('otra:llave')).toBeNull();
  });

  it('rejects non-UUID ids to avoid arbitrary patterns', () => {
    expect(() => seatLockPattern('*')).toThrow();
    expect(() => seatLockKey('abc', 'x')).toThrow();
  });
});
