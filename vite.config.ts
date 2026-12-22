import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';

/** Stamps dist/sw.js with a build id and the full list of built files so the installed app works offline. */
function offlineServiceWorker(): Plugin {
  let outDir = 'dist';
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
  return {
    name: 'emberwake-offline-sw',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const swPath = join(outDir, 'sw.js');
      const files = walk(outDir)
        .map((file) => relative(outDir, file).split('\\').join('/'))
        .filter((file) => file !== 'sw.js' && file !== 'precache.json' && !file.startsWith('models/characters/original/') && !file.endsWith('.map') && !file.endsWith('.nojekyll'));
      const id = String(Date.now().toString(36));
      const precache = ['./', ...files, 'precache.json'];
      // Keep a human- and test-readable copy of the exact build cache list beside the worker.
      // Fail the production build if the offline shell cannot be produced; do not silently ship a broken PWA.
      writeFileSync(join(outDir, 'precache.json'), JSON.stringify({ buildId: id, files: precache }, null, 2));
      const template = readFileSync(swPath, 'utf8');
      if (!template.includes('__BUILD_ID__') || !template.includes('__PRECACHE__')) {
        throw new Error('[emberwake-offline-sw] service worker template is missing a required build placeholder');
      }
      const source = template.replace('__BUILD_ID__', id).replace('__PRECACHE__', JSON.stringify(precache));
      if (source.includes('__BUILD_ID__') || source.includes('__PRECACHE__')) {
        throw new Error('[emberwake-offline-sw] build placeholders were not replaced');
      }
      writeFileSync(swPath, source);
    },
  };
}

// GitHub Pages serves this project under the repository-name path.
export default defineConfig({
  base: process.env.EMBERWAKE_BASE || '/EMBERWAKE_GAME/',
  plugins: [offlineServiceWorker()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } } },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
