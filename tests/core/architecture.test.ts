import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ModuleManager } from '@/core/ModuleManager';
import { silentLogger } from '@/core/Logger';
import { createModules } from '@/modules';

const SRC = resolve(__dirname, '../../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

/** Runtime import graph (type-only imports are erased and cannot cause initialization cycles). */
function runtimeGraph(): Map<string, string[]> {
  const all = new Set(files(SRC));
  const graph = new Map<string, string[]>();
  for (const file of all) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const deps: string[] = [];
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !(ts.isExportDeclaration(statement) && statement.moduleSpecifier)) continue;
      if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue;
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        if (clause?.isTypeOnly) continue;
        const named = clause?.namedBindings;
        // `import { type A, type B }` is erased entirely by the compiler too.
        if (clause && !clause.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)) continue;
      }
      const spec = (statement.moduleSpecifier as ts.StringLiteral).text;
      const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(file, '..', spec) : null;
      if (!base) continue;
      const target = [`${base}.ts`, join(base, 'index.ts')].find((c) => all.has(c));
      if (target) deps.push(target);
    }
    graph.set(file, deps);
  }
  return graph;
}

describe('architecture', () => {
  it('has no circular runtime imports in src/', () => {
    const graph = runtimeGraph();
    const state = new Map<string, 1 | 2>();
    const cycles: string[] = [];
    const visit = (file: string, chain: string[]): void => {
      if (state.get(file) === 2) return;
      if (state.get(file) === 1) {
        cycles.push([...chain.slice(chain.indexOf(file)), file].map((f) => f.replace(SRC, 'src')).join(' -> '));
        return;
      }
      state.set(file, 1);
      for (const dep of graph.get(file) ?? []) visit(dep, [...chain, file]);
      state.set(file, 2);
    };
    for (const file of graph.keys()) visit(file, []);
    expect(cycles).toEqual([]);
  });

  it('registers every module exactly once and resolves a dependency order without missing dependencies', () => {
    const manager = new ModuleManager(silentLogger);
    for (const m of createModules()) manager.add(m);
    const order = manager.resolveOrder().map((m) => m.id);
    expect(new Set(order).size).toBe(order.length);
    for (const early of ['engine', 'save', 'settings', 'graphics', 'audio']) expect(order.indexOf(early)).toBeLessThan(order.indexOf('world'));
    expect(order.indexOf('graphics')).toBeLessThan(order.indexOf('world'));
    expect(order.indexOf('flow')).toBeGreaterThan(order.indexOf('settings'));
  });

  it('keeps required modules from depending on optional ones', () => {
    const modules = createModules();
    const optional = new Set(modules.filter((m) => m.optional).map((m) => m.id));
    expect(optional.size).toBeGreaterThan(0);
    for (const m of modules.filter((x) => !x.optional)) {
      for (const dep of m.dependsOn ?? []) expect(optional.has(dep), `required "${m.id}" depends on optional "${dep}"`).toBe(false);
    }
  });
});
