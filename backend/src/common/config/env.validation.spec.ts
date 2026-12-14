import { validateEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgres://skysworn:skysworn@localhost:5432/skysworn',
  REDIS_URL: 'redis://localhost:6379',
  FRONTEND_ORIGIN: 'http://localhost:5173',
};

describe('validateEnv', () => {
  it('accepts a valid configuration and applies defaults', () => {
    const env = validateEnv({ ...VALID });
    expect(env.DATABASE_URL).toBe(VALID.DATABASE_URL);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.STATUS_SIMULATOR_ENABLED).toBe(false);
    expect(env.THROTTLE_TTL_MS).toBe(60000);
    expect(env.THROTTLE_LIMIT).toBe(100);
  });

  it('applies the per-route rate limits decided in Q11', () => {
    const env = validateEnv({ ...VALID });
    expect(env.SEARCH_THROTTLE_LIMIT).toBe(60);
    expect(env.SEARCH_THROTTLE_TTL_MS).toBe(60000);
    expect(env.STATUS_THROTTLE_LIMIT).toBe(20);
    expect(env.STATUS_THROTTLE_TTL_MS).toBe(60000);
    expect(env.SEAT_LOCK_THROTTLE_LIMIT).toBe(120);
    expect(env.SEAT_LOCK_THROTTLE_TTL_MS).toBe(60000);
  });

  it('limits bookings to 10 per minute by default (HU3 Q12)', () => {
    const env = validateEnv({ ...VALID });
    expect(env.BOOKING_THROTTLE_LIMIT).toBe(10);
    expect(env.BOOKING_THROTTLE_TTL_MS).toBe(60000);
  });

  it('parses the per-route rate limits from strings', () => {
    const env = validateEnv({
      ...VALID,
      SEARCH_THROTTLE_LIMIT: '5',
      STATUS_THROTTLE_TTL_MS: '2000',
      SEAT_LOCK_THROTTLE_LIMIT: '1000',
    });
    expect(env.SEARCH_THROTTLE_LIMIT).toBe(5);
    expect(env.STATUS_THROTTLE_TTL_MS).toBe(2000);
    expect(env.SEAT_LOCK_THROTTLE_LIMIT).toBe(1000);
  });

  it.each([
    'SEARCH_THROTTLE_LIMIT',
    'STATUS_THROTTLE_LIMIT',
    'SEAT_LOCK_THROTTLE_LIMIT',
    'BOOKING_THROTTLE_LIMIT',
    'SEARCH_THROTTLE_TTL_MS',
    'STATUS_THROTTLE_TTL_MS',
    'SEAT_LOCK_THROTTLE_TTL_MS',
    'BOOKING_THROTTLE_TTL_MS',
  ])('rejects %s when it is not a positive integer', (key) => {
    for (const value of ['0', '-1', '1.5', 'abc', '']) {
      expect(() => validateEnv({ ...VALID, [key]: value })).toThrow(key);
    }
  });

  it.each([
    'SEARCH_THROTTLE_TTL_MS',
    'STATUS_THROTTLE_TTL_MS',
    'SEAT_LOCK_THROTTLE_TTL_MS',
    'BOOKING_THROTTLE_TTL_MS',
  ])('rejects a %s window shorter than one second', (key) => {
    expect(() => validateEnv({ ...VALID, [key]: '999' })).toThrow(key);
  });

  it('locks seats for 5 minutes by default and accepts a shorter TTL for tests (A5)', () => {
    expect(validateEnv({ ...VALID }).SEAT_LOCK_TTL_SECONDS).toBe(300);
    expect(validateEnv({ ...VALID, SEAT_LOCK_TTL_SECONDS: '2' }).SEAT_LOCK_TTL_SECONDS).toBe(2);
  });

  it('rejects a SEAT_LOCK_TTL_SECONDS that is not a positive integer', () => {
    for (const value of ['0', '-1', '1.5', 'abc', '']) {
      expect(() => validateEnv({ ...VALID, SEAT_LOCK_TTL_SECONDS: value })).toThrow(
        'SEAT_LOCK_TTL_SECONDS',
      );
    }
  });

  it('sweeps expired locks every 5 s by default and accepts a shorter interval for tests (D3)', () => {
    expect(validateEnv({ ...VALID }).SEAT_LOCK_SWEEP_INTERVAL_MS).toBe(5000);
    expect(
      validateEnv({ ...VALID, SEAT_LOCK_SWEEP_INTERVAL_MS: '200' }).SEAT_LOCK_SWEEP_INTERVAL_MS,
    ).toBe(200);
  });

  it('rejects a SEAT_LOCK_SWEEP_INTERVAL_MS outside 100..60000 or not an integer', () => {
    for (const value of ['99', '60001', '0', '-5', '1.5', 'abc', '']) {
      expect(() => validateEnv({ ...VALID, SEAT_LOCK_SWEEP_INTERVAL_MS: value })).toThrow(
        'SEAT_LOCK_SWEEP_INTERVAL_MS',
      );
    }
  });

  it('charges 120000 COP per extra bag by default and parses the fee from a string (HU3 Q4)', () => {
    expect(validateEnv({ ...VALID }).EXTRA_BAGGAGE_FEE_COP).toBe(120_000);
    expect(validateEnv({ ...VALID, EXTRA_BAGGAGE_FEE_COP: '95000' }).EXTRA_BAGGAGE_FEE_COP).toBe(
      95_000,
    );
    expect(validateEnv({ ...VALID, EXTRA_BAGGAGE_FEE_COP: '0' }).EXTRA_BAGGAGE_FEE_COP).toBe(0);
  });

  it('rejects an EXTRA_BAGGAGE_FEE_COP that is negative or not a whole number of pesos', () => {
    for (const value of ['-1', '1.5', 'abc', '']) {
      expect(() => validateEnv({ ...VALID, EXTRA_BAGGAGE_FEE_COP: value })).toThrow(
        'EXTRA_BAGGAGE_FEE_COP',
      );
    }
  });

  it('parses PORT and STATUS_SIMULATOR_ENABLED from strings', () => {
    const env = validateEnv({ ...VALID, PORT: '4000', STATUS_SIMULATOR_ENABLED: 'true' });
    expect(env.PORT).toBe(4000);
    expect(env.STATUS_SIMULATOR_ENABLED).toBe(true);
  });

  it.each(['DATABASE_URL', 'REDIS_URL', 'FRONTEND_ORIGIN'])(
    'fails at startup when %s is missing',
    (key) => {
      const config: Record<string, unknown> = { ...VALID };
      delete config[key];
      expect(() => validateEnv(config)).toThrow(key);
    },
  );

  it.each([
    ['DATABASE_URL', 'mysql://localhost/db'],
    ['REDIS_URL', 'http://localhost:6379'],
    ['FRONTEND_ORIGIN', 'localhost:5173'],
    ['PORT', 'abc'],
    ['NODE_ENV', 'staging'],
  ])('rejects %s with an invalid format (%s)', (key, value) => {
    expect(() => validateEnv({ ...VALID, [key]: value })).toThrow(key);
  });
});
