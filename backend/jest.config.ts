import type { Config } from 'jest';

/** Pruebas unitarias: no requieren Postgres ni Redis. */
export const unitProject: Config = {
  displayName: 'unit',
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
};

const config: Config = {
  ...unitProject,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    '!src/**/*.module.ts',
    '!src/database/**',
    '!src/**/*.spec.ts',
  ],
  coverageReporters: ['text', 'json-summary', 'lcov'],
};

export default config;
