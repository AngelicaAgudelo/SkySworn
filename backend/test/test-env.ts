/** Valores por defecto del entorno de pruebas (puertos de docker-compose.test.yml). */
export const TEST_ENV = {
  NODE_ENV: 'test',
  PORT: '3001',
  DATABASE_URL: 'postgres://skysworn:skysworn@localhost:5433/skysworn_test',
  REDIS_URL: 'redis://localhost:6380',
  FRONTEND_ORIGIN: 'http://localhost:5173',
  STATUS_SIMULATOR_ENABLED: 'true',
} as const;

export function applyTestEnv(): void {
  for (const [key, value] of Object.entries(TEST_ENV)) {
    // Se respetan variables definidas explícitamente (p. ej. en CI), salvo NODE_ENV.
    if (key === 'NODE_ENV' || process.env[`TEST_${key}`] === undefined) {
      process.env[key] = value;
    } else {
      process.env[key] = process.env[`TEST_${key}`];
    }
  }
}
