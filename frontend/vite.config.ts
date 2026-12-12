import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const r = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// El kit de marca se consume directamente desde docs/brand (spec §6): alias @brand.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@brand': r('../docs/brand'),
      // En el frontend se compila el código fuente de shared (sin paso de build previo).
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
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/main.tsx', 'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/vite-env.d.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      thresholds: { lines: 80 },
    },
  },
});
