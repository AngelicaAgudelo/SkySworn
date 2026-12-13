import { defineConfig, devices } from '@playwright/test';
import { E2E_API_URL, E2E_WEB_ENV, E2E_WEB_ORIGIN, E2E_WEB_PORT } from './e2e/support/env.ts';

// Full stack: Vite dev server + built API on the docker-compose.test.yml Postgres/Redis.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_WEB_ORIGIN,
    // The installed Chrome; PW_BROWSER=bundled uses `npx playwright install chromium` instead.
    channel: process.env.PW_BROWSER === 'bundled' ? undefined : 'chrome',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/support/start-api.ts',
      url: `${E2E_API_URL}/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `npx vite --port ${E2E_WEB_PORT} --strictPort`,
      url: E2E_WEB_ORIGIN,
      env: E2E_WEB_ENV,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
