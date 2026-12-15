import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ModuleManager } from '../../src/core/ModuleManager';
import type { GameModule } from '../../src/shared/contracts/module';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });
const files = walk(SRC);

/** Reads module ids and dependencies straight from source, so the check works without loading three.js. */
function describeModules(): { cls: string; id: string; dependsOn: string[] }[] {
  const registry = readFileSync(join(SRC, 'modules.ts'), 'utf8');
  const classes = [...registry.matchAll(/new (\w+)\(/g)].map((m) => m[1] as string);
  // Module groups exported by other teams (`...gameplayModules`) are expanded from their own definitions.
  for (const spread of [...registry.matchAll(/\.\.\.(\w+)/g)].map((m) => m[1] as string)) {
    const file = files.find((f) => new RegExp(`(?:const|function) ${spread}\\b`).test(readFileSync(f, 'utf8')));
    if (!file) throw new Error(`no definition for ${spread}`);
    const text = readFileSync(file, 'utf8');
    const start = text.search(new RegExp(`(?:const|function) ${spread}\\b`));
    const block = text.slice(start, text.indexOf('];', start) + 2);
    classes.push(...[...block.matchAll(/new (\w+)\(/g)].map((m) => m[1] as string));
  }
  return classes.map((cls) => {
    const file = files.find((f) => new RegExp(`class ${cls}\\b`).test(readFileSync(f, 'utf8')));
    if (!file) throw new Error(`no source for ${cls}`);
    const text = readFileSync(file, 'utf8');
    const id = /readonly id = '([^']+)'/.exec(text.slice(text.indexOf(`class ${cls}`)))?.[1];
    if (!id) throw new Error(`no id for ${cls}`);
    const deps = /readonly dependsOn = \[([^\]]*)\]/.exec(text.slice(text.indexOf(`class ${cls}`)))?.[1] ?? '';
    return { cls, id, dependsOn: [...deps.matchAll(/'([^']+)'/g)].map((m) => m[1] as string) };
  });
}

const logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined } as never;

describe('module registration and load order', () => {
  const mods = describeModules();
  const manager = new ModuleManager(logger);
  for (const m of mods) manager.add({ id: m.id, dependsOn: m.dependsOn, init: () => undefined } as unknown as GameModule);
  const order = manager.resolveOrder().map((m) => m.id);

  it('registers each module exactly once and every dependency exists (no cycles)', () => {
    expect(new Set(mods.map((m) => m.id)).size).toBe(mods.length);
    expect(order).toHaveLength(mods.length);
  });

  it('loads the science modules after everything they use', () => {
    const at = (id: string): number => order.indexOf(id);
    const science = mods.find((m) => m.id === 'science-progress')!;
    for (const dep of science.dependsOn) expect(at(dep)).toBeLessThan(at('science-progress'));
    expect(at('revival')).toBeLessThan(at('science-progress'));
    expect(at('frontier-panels')).toBeGreaterThan(at('science-progress'));
  });

  it('science adds exactly one module and people are revived by the single revival system', () => {
    expect(mods.filter((m) => m.cls.startsWith('Science')).map((m) => m.id)).toEqual(['science-progress']);
    expect(mods.filter((m) => /revival|sleeper/i.test(m.id)).map((m) => m.id)).toEqual(['revival']);
  });

  it('science save id is unique among saveables', () => {
    const ids = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/saveId: ([A-Z_]+|'[^']+')/g)].map((m) => m[1] as string));
    expect(ids.filter((i) => i === 'SCIENCE_SAVE_ID')).toHaveLength(1);
  });
});
