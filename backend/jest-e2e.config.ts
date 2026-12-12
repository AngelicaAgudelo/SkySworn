import type { Config } from 'jest';

/** Pruebas e2e/integración contra Postgres y Redis reales (docker-compose.test.yml). */
export const e2eProject: Config = {
  displayName: 'e2e',
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  globalSetup: '<rootDir>/test/global-setup.ts',
  testTimeout: 20000,
};

export default e2eProject;
