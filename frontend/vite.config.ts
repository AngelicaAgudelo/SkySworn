import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The brand kit is read straight from docs/brand (spec §6).
export default defineConfig({
  plugins: [react()],
  // The root .env is shared with the backend; STATUS_SIMULATOR_ENABLED drives both sides.
  envDir: r('..'),
  envPrefix: ['VITE_', 'STATUS_SIMULATOR_ENABLED'],
  resolve: {
    alias: {
      '@brand': r('../docs/brand'),
      // Compile shared from source, with no prior build step.
      '@skysworn/shared': r('../shared/src/index.ts'),
      '@': r('./src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [r('.'), r('../docs/brand'), r('../shared/src')] },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Fixed values so the local .env never changes test results.
    env: { VITE_API_URL: 'http://localhost:3000/api', STATUS_SIMULATOR_ENABLED: 'false' },
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/vite-env.d.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // Per-folder gates for the HU3 views (A9) and the HU4 dashboard (Q18).
      thresholds: {
        lines: 80,
        'src/views/checkout/**': { lines: 80 },
        'src/views/booking/**': { lines: 80 },
        'src/views/dashboard/**': { lines: 80 },
      },
    },
  },
});
