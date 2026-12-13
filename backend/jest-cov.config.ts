import type { Config } from 'jest';
import base, { unitProject } from './jest.config';
import { e2eProject } from './jest-e2e.config';

/** Combined unit + e2e coverage with the plan gate: ≥ 80 % lines. */
const config: Config = {
  projects: [unitProject, e2eProject],
  // testTimeout is global in "projects" mode: it is not inherited from e2eProject.
  testTimeout: e2eProject.testTimeout,
  collectCoverageFrom: base.collectCoverageFrom,
  coverageReporters: base.coverageReporters,
  coverageThreshold: {
    global: { lines: 80 },
    './src/common/': { lines: 80 },
    './src/flights/': { lines: 80 },
    './src/seats/': { lines: 80 },
    './src/realtime/': { lines: 80 },
    './src/bookings/': { lines: 80 },
  },
};

export default config;
