import { validateEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgres://skysworn:skysworn@localhost:5432/skysworn',
  REDIS_URL: 'redis://localhost:6379',
  FRONTEND_ORIGIN: 'http://localhost:5173',
};

describe('validateEnv', () => {
  it('acepta una configuración válida y aplica valores por defecto', () => {
    const env = validateEnv({ ...VALID });
    expect(env.DATABASE_URL).toBe(VALID.DATABASE_URL);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.STATUS_SIMULATOR_ENABLED).toBe(false);
    expect(env.THROTTLE_TTL_MS).toBe(60000);
    expect(env.THROTTLE_LIMIT).toBe(100);
  });

  it('convierte PORT y STATUS_SIMULATOR_ENABLED desde texto', () => {
    const env = validateEnv({ ...VALID, PORT: '4000', STATUS_SIMULATOR_ENABLED: 'true' });
    expect(env.PORT).toBe(4000);
    expect(env.STATUS_SIMULATOR_ENABLED).toBe(true);
  });

  it.each(['DATABASE_URL', 'REDIS_URL', 'FRONTEND_ORIGIN'])(
    'falla al arrancar si falta %s',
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
  ])('rechaza %s con formato inválido (%s)', (key, value) => {
    expect(() => validateEnv({ ...VALID, [key]: value })).toThrow(key);
  });
});
