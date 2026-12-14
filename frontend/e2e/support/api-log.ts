// The Playwright web servers drop the APIs' stdout: without a file, a worker warning or a crash
// during a run leaves no trace. Each run rewrites `frontend/e2e-logs/<name>.log` (gitignored).
import { mkdirSync, openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { StdioOptions } from 'node:child_process';

const LOG_DIR = fileURLToPath(new URL('../../e2e-logs/', import.meta.url));

export function apiLogStdio(name: string): StdioOptions {
  mkdirSync(LOG_DIR, { recursive: true });
  const log = openSync(`${LOG_DIR}${name}.log`, 'w');
  return ['ignore', log, log];
}
