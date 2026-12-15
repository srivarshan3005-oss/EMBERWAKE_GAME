import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';

/** Stamps dist/sw.js with a build id and the full list of built files so the installed app works offline. */
function offlineServiceWorker(): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
  return {
    name: 'emberwake-offline-sw',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); root = config.root; },
    closeBundle() {
      const swPath = join(outDir, 'sw.js');
      try {
        const files = walk(outDir)
          .map((file) => relative(outDir, file).split('\\').join('/'))
          .filter((file) => file !== 'sw.js' && !file.endsWith('.map') && !file.endsWith('.nojekyll'));
        const precache = ['./', ...files];
        const id = String(Date.now().toString(36));
        const source = readFileSync(swPath, 'utf8').replace('__BUILD_ID__', id).replace('__PRECACHE__', JSON.stringify(precache));
        writeFileSync(swPath, source);
      } catch (err) {
        console.warn(`[emberwake-offline-sw] could not stamp service worker in ${root}:`, err);
      }
    },
  };
}

// GitHub Pages serves this project under the repository-name path.
export default defineConfig({
  base: process.env.EMBERWAKE_BASE ?? '/EMBERWAKE_GAME/',
  plugins: [offlineServiceWorker()],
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
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
