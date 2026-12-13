// Dedicated ports and database so the e2e run never collides with `npm run dev` or the backend e2e suite.
export const E2E_API_PORT = 3100;
export const E2E_WEB_PORT = 5180;
export const E2E_WEB_ORIGIN = `http://localhost:${E2E_WEB_PORT}`;
export const E2E_API_URL = `http://localhost:${E2E_API_PORT}/api`;

const TEST_POSTGRES = 'postgres://skysworn:skysworn@localhost:5433';

export const E2E_DATABASE = {
  name: 'skysworn_e2e',
  adminUrl: `${TEST_POSTGRES}/skysworn_test`,
};

export const E2E_API_ENV = {
  NODE_ENV: 'production',
  PORT: String(E2E_API_PORT),
  DATABASE_URL: `${TEST_POSTGRES}/${E2E_DATABASE.name}`,
  REDIS_URL: 'redis://localhost:6380',
  FRONTEND_ORIGIN: E2E_WEB_ORIGIN,
  STATUS_SIMULATOR_ENABLED: 'true',
};

export const E2E_WEB_ENV = {
  VITE_API_URL: E2E_API_URL,
  STATUS_SIMULATOR_ENABLED: 'true',
};

/**
 * A second API and web server with a short lock TTL, for the expiration spec only (D8). Its own
 * Redis database keeps the main API's expiration worker from claiming these locks.
 */
export const E2E_EXPIRY_TTL_SECONDS = 6;
export const E2E_EXPIRY_API_PORT = 3101;
export const E2E_EXPIRY_WEB_PORT = 5181;
export const E2E_EXPIRY_WEB_ORIGIN = `http://localhost:${E2E_EXPIRY_WEB_PORT}`;
export const E2E_EXPIRY_API_URL = `http://localhost:${E2E_EXPIRY_API_PORT}/api`;

export const E2E_EXPIRY_API_ENV = {
  ...E2E_API_ENV,
  PORT: String(E2E_EXPIRY_API_PORT),
  REDIS_URL: 'redis://localhost:6380/1',
  FRONTEND_ORIGIN: E2E_EXPIRY_WEB_ORIGIN,
  SEAT_LOCK_TTL_SECONDS: String(E2E_EXPIRY_TTL_SECONDS),
  SEAT_LOCK_SWEEP_INTERVAL_MS: '200',
};

export const E2E_EXPIRY_WEB_ENV = { ...E2E_WEB_ENV, VITE_API_URL: E2E_EXPIRY_API_URL };
