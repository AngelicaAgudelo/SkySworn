/** Defaults point to the docker-compose.test.yml ports. */
export const TEST_ENV = {
  NODE_ENV: 'test',
  PORT: '3001',
  DATABASE_URL: 'postgres://skysworn:skysworn@localhost:5433/skysworn_test',
  REDIS_URL: 'redis://localhost:6380',
  FRONTEND_ORIGIN: 'http://localhost:5173',
  STATUS_SIMULATOR_ENABLED: 'true',
  // High enough that the concurrency bursts assert 200 vs 409, never 429 (spec §6, Q11).
  SEAT_LOCK_THROTTLE_LIMIT: '10000',
  // Same for the booking concurrency bursts (HU3 Q12).
  BOOKING_THROTTLE_LIMIT: '10000',
} as const;

export function applyTestEnv(): void {
  for (const [key, value] of Object.entries(TEST_ENV)) {
    // Explicitly set variables (e.g. in CI) win, except NODE_ENV.
    if (key === 'NODE_ENV' || process.env[`TEST_${key}`] === undefined) {
      process.env[key] = value;
    } else {
      process.env[key] = process.env[`TEST_${key}`];
    }
  }
}
