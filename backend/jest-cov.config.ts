import type { Config } from 'jest';
import base, { unitProject } from './jest.config';
import { e2eProject } from './jest-e2e.config';

/** Cobertura combinada (unit + e2e) con el gate del plan: ≥ 80 % de líneas. */
const config: Config = {
  projects: [unitProject, e2eProject],
  collectCoverageFrom: base.collectCoverageFrom,
  coverageReporters: base.coverageReporters,
  coverageThreshold: {
    global: { lines: 80 },
    './src/common/': { lines: 80 },
  },
};

export default config;
