// Playwright webServer for the short-TTL API (D8). It runs the build that start-api.ts made:
// project web servers start after the top-level ones, so the database and dist-e2e are ready.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apiLogStdio } from './api-log.ts';
import { E2E_EXPIRY_API_ENV } from './env.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));

const api = spawn(process.execPath, ['backend/dist-e2e/main.js'], {
  cwd: root,
  env: { ...process.env, ...E2E_EXPIRY_API_ENV },
  stdio: apiLogStdio('expiry-api'),
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => api.kill(signal));
api.on('exit', (code) => process.exit(code ?? 0));
