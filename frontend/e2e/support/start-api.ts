// Playwright webServer for the API: a fresh e2e database (migrations + seed), then the built API.
// Runs against the docker-compose.test.yml services so the dev database is never touched.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { apiLogStdio } from './api-log.ts';
import { E2E_API_ENV, E2E_DATABASE } from './env.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const env = { ...process.env, ...E2E_API_ENV };

function run(args: string[]): void {
  const result = spawnSync('npm', args, { cwd: root, env, stdio: 'inherit', shell: true });
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed`);
}

async function recreateDatabase() {
  const admin = new pg.Client({ connectionString: E2E_DATABASE.adminUrl });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${E2E_DATABASE.name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${E2E_DATABASE.name}`);
  } finally {
    await admin.end();
  }
}

await recreateDatabase();
run(['run', 'migration:run', '-w', 'backend']);
run(['run', 'seed', '-w', 'backend']);
run(['run', 'build', '-w', 'shared']);
// Own output dir: `nest build` would wipe backend/dist under a running `npm run dev`.
run(['exec', '-w', 'backend', '--', 'tsc', '-p', 'tsconfig.build.json', '--outDir', 'dist-e2e']);

const api = spawn(process.execPath, ['backend/dist-e2e/main.js'], {
  cwd: root,
  env,
  stdio: apiLogStdio('api'),
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => api.kill(signal));
api.on('exit', (code) => process.exit(code ?? 0));
