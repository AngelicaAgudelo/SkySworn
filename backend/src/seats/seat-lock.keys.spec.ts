import {
  EXPIRATIONS_KEY,
  expirationMember,
  flightLockKeyPrefix,
  flightLocksPattern,
  lockKey,
  sessionLocksKey,
} from './seat-lock.keys';

describe('seat lock key contract (spec §4, Q1)', () => {
  const flightId = '11111111-1111-4111-8111-111111111111';
  const seatId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';

  it('lockKey = lock:flight:{flightId}:seat:{seatId}', () => {
    expect(lockKey(flightId, seatId)).toBe(`lock:flight:${flightId}:seat:${seatId}`);
  });

  it('flightLocksPattern matches every seat lock of a flight', () => {
    expect(flightLocksPattern(flightId)).toBe(`lock:flight:${flightId}:seat:*`);
  });

  it('sessionLocksKey = session_locks:{flightId}:{sessionId}', () => {
    expect(sessionLocksKey(flightId, sessionId)).toBe(`session_locks:${flightId}:${sessionId}`);
  });

  it('the expirations index is a single sorted set', () => {
    expect(EXPIRATIONS_KEY).toBe('locks:expirations');
  });

  it('an expirations member is {flightId}:{seatId}', () => {
    expect(expirationMember(flightId, seatId)).toBe(`${flightId}:${seatId}`);
  });

  it('every lock key of a flight starts with its prefix', () => {
    expect(lockKey(flightId, seatId)).toBe(`${flightLockKeyPrefix(flightId)}${seatId}`);
  });

  it.each(['*', 'abc', `${flightId}*`, ''])(
    'rejects the non-UUID flightId %p to avoid arbitrary SCAN patterns',
    (bad) => {
      expect(() => flightLocksPattern(bad)).toThrow();
      expect(() => lockKey(bad, seatId)).toThrow();
      expect(() => sessionLocksKey(bad, sessionId)).toThrow();
      expect(() => flightLockKeyPrefix(bad)).toThrow();
      expect(() => expirationMember(bad, seatId)).toThrow();
    },
  );

  it('rejects a non-UUID seatId or sessionId', () => {
    expect(() => lockKey(flightId, 'seat-1')).toThrow();
    expect(() => sessionLocksKey(flightId, 'session')).toThrow();
    expect(() => expirationMember(flightId, 'seat-1')).toThrow();
  });
});
