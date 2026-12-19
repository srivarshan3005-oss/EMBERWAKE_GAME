// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGameConfig } from '@/config/gameConfig';
import { EventBus } from '@/core/EventBus';
import { silentLogger } from '@/core/Logger';
import { ModuleManager } from '@/core/ModuleManager';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { createModules } from '@/modules';
import { GameplayActorToken, GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { ScienceProgressToken } from '@/science/ScienceProgressModule';
import { renderNotes } from '@/science/ui/labPanel';
import type { PanelEnv } from '@/science/ui/kit';
import type { GameContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

function stubCanvas2d(): void {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'canvas') return document.createElement('canvas');
      return () => undefined;
    },
    set: (target, key: string, value) => { target[key] = value; return true; },
  });
  HTMLCanvasElement.prototype.getContext = (() => context) as never;
}

/** The real module graph with the real journal rendered into jsdom: every visible button must do something real. */
describe('research journal (real modules, real DOM)', () => {
  const events = new EventBus<GameEvents>(); const services = new ServiceRegistry(); const manager = new ModuleManager(silentLogger);
  const renderer = { info: { render: { calls: 1, triangles: 1 }, memory: { geometries: 1, textures: 1 } }, setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), shadowMap: { enabled: false } };
  const notes: Array<[string, boolean | undefined]> = []; const went: string[] = [];
  let host: HTMLElement; let env: PanelEnv;

  beforeAll(async () => {
    stubCanvas2d(); localStorage.clear();
    const canvas = document.createElement('canvas'); document.body.append(canvas);
    const ctx: GameContext = { services, events, log: silentLogger, render: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), renderer: renderer as never, canvas }, config: createGameConfig(new URLSearchParams('quality=medium'), { isTouch: false }) };
    for (const m of createModules()) manager.add(m);
    await manager.initAll(ctx);
    host = document.createElement('div'); document.body.append(host);
    const player = services.get(Tokens.Player);
    env = {
      host, api: services.get(GameplayApiToken), hub: services.get(ScienceProgressToken), notify: (m, ok) => { notes.push([m, ok]); }, go: (t) => { went.push(t); },
      stock: { count: () => 0 }, playerPosition: () => ({ x: player.position.x, y: player.position.y, z: player.position.z }),
      rerender: () => { host.innerHTML = ''; renderNotes(env); },
    };
  });
  afterAll(() => manager.disposeAll());

  const text = () => host.textContent ?? '';
  const click = (label: string): HTMLButtonElement => { const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label) as HTMLButtonElement | undefined; expect(b, `button "${label}"`).toBeDefined(); b!.click(); return b!; };

  it('shows the journal sections with real numbers', () => {
    host.innerHTML = ''; renderNotes(env);
    for (const h of ['Research journal', 'Next objectives', 'The Stilling Dossier', 'Experiment records']) expect(text()).toContain(h);
    expect(text()).toMatch(/\d+\/102 technologies/); expect(text()).toContain('0/21 pieces of evidence');
    for (const r of ['Verdant Expanse', 'Forgotten Reach']) expect(text()).toContain(r);
  });
  it('"Show in tree" really navigates to the tree', () => {
    host.innerHTML = ''; renderNotes(env); went.length = 0; click('Show in tree'); expect(went).toEqual(['techtree']);
  });
  it('"Start research" on a suggested technology really starts it, and suggestions step aside while it runs', () => {
    const science = env.api.science; science.grantKnowledge(500);
    host.innerHTML = ''; renderNotes(env);
    const enabled = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Start research' && !(b as HTMLButtonElement).disabled);
    expect(enabled.length).toBeGreaterThan(0);
    expect(science.getActiveResearch()).toBeNull(); notes.length = 0; (enabled[0] as HTMLButtonElement).click();
    expect(science.getActiveResearch()).not.toBeNull(); expect(notes.at(-1)![1]).toBe(true);
    host.innerHTML = ''; renderNotes(env);
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Start research')).toBe(false);
    expect(text()).toContain('Researching:'); expect(text()).toContain('Finish the research in progress');
  });
  it('disables "Start research" for a suggestion that cannot start yet instead of pretending', () => {
    const science = env.api.science; science.update(10_000); // finish whatever is running
    host.innerHTML = ''; renderNotes(env);
    const all = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Start research') as HTMLButtonElement[];
    expect(all.length).toBeGreaterThan(0);
    for (const b of all.filter((x) => x.disabled)) { notes.length = 0; b.click(); expect(notes).toHaveLength(0); expect(science.getActiveResearch()).toBeNull(); }
  });
  it('"Examine evidence beside me" refuses honestly when nothing is in reach', () => {
    host.innerHTML = ''; renderNotes(env); notes.length = 0; click('Examine evidence beside me');
    expect(notes.at(-1)![0]).toContain('No evidence within reach'); expect(env.hub.clues.collectedCount()).toBe(0);
  });
  it('"Examine evidence beside me" understands the clue the player stands beside, pays once, and the journal shows it', () => {
    const hub = env.hub; const player = services.get(Tokens.Player);
    const p = hub.clues.placement('verdant_handprints')!; player.teleportTo(p.x, p.z);
    const k0 = env.api.science.getKnowledge(); notes.length = 0;
    host.innerHTML = ''; renderNotes(env); click('Examine evidence beside me');
    expect(hub.clues.isCollected('verdant_handprints')).toBe(true); expect(env.api.science.getKnowledge()).toBeGreaterThan(k0);
    expect(notes.at(-1)![0]).toContain('Handprints in Pale Stone'); expect(text()).toContain('1/3 pieces understood'); expect(text()).toContain('1/21 pieces of evidence');
    const k1 = env.api.science.getKnowledge(); click('Examine evidence beside me'); // already understood: nothing nearby left to examine
    expect(env.api.science.getKnowledge()).toBe(k1);
  });
  it('a guest acting through the host examines evidence at the guest\'s position, not the host\'s', () => {
    const hub = env.hub; const actor = services.get(GameplayActorToken);
    const p = hub.clues.placement('ironback_mineral_vein')!;
    expect(hub.examineClue('ironback_mineral_vein')).toMatchObject({ ok: false, reason: 'too_far' });
    const r = actor.run({ x: p.x, y: 0, z: p.z }, () => hub.examineClue('ironback_mineral_vein'));
    expect(r.ok).toBe(true); expect(hub.examineClue('ironback_mineral_vein')).toMatchObject({ ok: false, reason: 'already_collected' });
  });
  it('records a blocked experiment from the Lab and shows it in the journal', () => {
    const hub = env.hub; hub.noteBlockedExperiment('germination_study', 'Germination Study', 'You need a research table.');
    host.innerHTML = ''; renderNotes(env);
    expect(text()).toContain('Germination Study: not run'); expect(text()).toContain('research table');
  });
  it('shows evidence that is waiting on research, and what research it needs', () => {
    host.innerHTML = ''; renderNotes(env);
    expect(text()).toMatch(/Evidence (you can understand|waiting on research)/);
  });
  it('survives a full save/load of the real hub without re-paying or losing the journal state', () => {
    const hub = env.hub; const k = env.api.science.getKnowledge();
    const data = JSON.parse(JSON.stringify(hub.serialize())); hub.restore(data);
    expect(hub.clues.isCollected('verdant_handprints')).toBe(true); expect(hub.clues.isCollected('ironback_mineral_vein')).toBe(true);
    expect(env.api.science.getKnowledge()).toBe(k);
    host.innerHTML = ''; renderNotes(env); expect(text()).toContain('2/21 pieces of evidence');
  });
});
