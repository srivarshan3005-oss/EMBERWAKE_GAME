import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves this project under the repository-name path.
export default defineConfig({
  base: process.env.EMBERWAKE_BASE ?? '/EMBERWAKE_GAME/',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The 240-day wildlife simulation legitimately exceeds 15s on hosted CI.
    testTimeout: 30_000,
    hookTimeout: 15_000,
  },
});
