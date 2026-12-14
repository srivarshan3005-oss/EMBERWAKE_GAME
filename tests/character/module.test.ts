import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { EventBus } from '@/core/EventBus';
import { Tokens } from '@/shared/tokens';
import { CharacterModule, CharacterApiToken, FALL_SAFE_SPEED } from '@/character/CharacterModule';
import { PlayerController, PlayerAvatarToken } from '@/player/PlayerModule';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import type { Interactable } from '@/shared/contracts/interaction';
import { FakeElement, installFakeDom } from './fakeDom';

function boot(opts: { lake?: boolean; storage?: Record<string, string> } = {}) {
  const dom = installFakeDom();
  for (const [k, v] of Object.entries(opts.storage ?? {})) dom.storage.set(k, v);
  const inv = new Map<string, number>();
  const researched = new Set<string>();
  const damage: Array<[number, string]> = [];
  const vitals = {
    state: { health: 100, stamina: 100, dead: false }, spendStamina: () => true,
    damage: (n: number, cause: string) => { damage.push([n, cause]); vitals.state.health -= n; }, respawn: () => { vitals.state.dead = false; vitals.state.health = 60; },
  };
  const villagers: Array<Record<string, unknown>> = [];
  const structures: Array<Record<string, unknown>> = [];
  const wildlife = { stealth: 1 };
  const world = {
    seed: 5, size: 2048, halfSize: 1024, waterLevel: 0, spawnPoint: { x: 0, y: 3, z: 0 }, isReady: true,
    getHeightAt: (x: number) => (opts.lake && x > 50 ? -8 : 3), getSlopeAt: () => 0.05, getRegionAt: () => 'verdant_expanse', getBiomeAt: () => 'forest', isWater: () => false,
    queryFeatures: (_x: number, _z: number, _r: number, out: never[] = []) => out, getFeature: () => undefined, removeFeature: () => false,
    isFeatureRemoved: () => false, discoverRegion: () => false, discoveredRegions: [],
    clock: { hour: 12, day: 1, dayLengthSeconds: 600, daylight: 1, isNight: false, setHour: () => undefined },
  };
  const services = new ServiceRegistry();
  const events = new EventBus<never>() as unknown as EventBus<Record<string, unknown>>;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const player = new PlayerController(world as never, camera);
  const avatar = new PlayerAvatar();
  const presses = new Set<string>();
  const providers: Array<{ collect: (o: unknown, r: number, out: Interactable[]) => void }> = [];
  const toasts: string[] = [];
  const stock = new Map<string, number>();
  services.register(Tokens.Player, player as never);
  services.register(PlayerAvatarToken, avatar);
  services.register(Tokens.World, world as never);
  services.register(Tokens.Ui, { root: dom.root, toast: (m: string) => toasts.push(m) } as never);
  services.register(Tokens.Input, { wasPressed: (a: string) => presses.has(a), isDown: () => false, move: { x: 0, y: 0 } } as never);
  services.register(Tokens.Save, { register: () => undefined } as never);
  services.register(Tokens.Interaction, { registerProvider: (p: never) => { providers.push(p); return () => undefined; } } as never);
  services.register(GameplayApiToken, {
    inventory: { add: (i: string, n: number) => { inv.set(i, (inv.get(i) ?? 0) + n); return n; }, count: (i: string) => inv.get(i) ?? 0, has: (i: string) => (inv.get(i) ?? 0) > 0, remove: (i: string, n: number) => { if ((inv.get(i) ?? 0) < n) return false; inv.set(i, (inv.get(i) ?? 0) - n); return true; } },
    science: { grantKnowledge: () => undefined, awardDiscovery: () => true, isResearched: (t: string) => researched.has(t) },
    vitals, construction: { getStructuresNear: () => structures.length ? structures : [{ complete: true, blueprintId: 'campfire', position: { x: 0, y: 3, z: 0 }, rotationY: 0 }] }, getInteractables: () => [], perform: () => ({ ok: true }),
  } as never);
  services.register(CivilizationWorldToken, { wildlife, civ: { villagers: {
    spawnVillager: (o: Record<string, unknown>) => { const v = { id: `villager_${villagers.length + 1}`, skills: { gathering: 0, farming: 0, building: 0, medicine: 0, trading: 0, hunting: 0, husbandry: 0, crafting: 0 }, ...o }; villagers.push(v); return v; },
    list: () => villagers, relationships: { adjust: () => undefined, interact: () => undefined },
  } } } as never);
  services.register(SettlementStockpileToken, { add: (i: string, n: number) => stock.set(i, (stock.get(i) ?? 0) + n) } as never);
  events.on('ui:toast' as never, ((e: { message: string }) => toasts.push(e.message)) as never);
  const mod = new CharacterModule();
  mod.init({ services, events, log: console, render: { scene, camera }, config: {} } as never);
  const collect = (): Interactable[] => { const out: Interactable[] = []; for (const p of providers) p.collect(player.position, 6, out); return out; };
  const frame = (n: number, dt = 1 / 60): void => { for (let i = 0; i < n; i++) { mod.fixedUpdate(dt); mod.update({ dt, realDt: dt, time: 0, alpha: 0 }); presses.clear(); } };
  return { mod, player, avatar, vitals, damage, inv, researched, villagers, stock, toasts, events, collect, frame, dom, wildlife, structures, camera, services };
}

describe('CharacterModule in a booted game context', () => {
  it('discovers, examines and revives a petrified human, then explores, carries and recovers from death', () => {
    const g = boot();
    expect(g.services.get(CharacterApiToken)).toBe(g.mod);
    const stone = g.mod.petrified.defs[0]!;
    g.player.teleportTo(stone.x - 8, stone.z); g.frame(30);
    expect(g.mod.petrified.statusOf(stone.id)).toBe('discovered');
    g.player.teleportTo(stone.x - 2.5, stone.z);
    let prompt = g.collect().find((i) => i.id === `character:${stone.id}`);
    expect(prompt?.prompt).toMatch(/Examine/);
    prompt!.onInteract(); expect(g.player.controlsLocked).toBe(true);
    g.frame(60 * 3);
    expect(g.mod.petrified.statusOf(stone.id)).toBe('examined'); expect(g.player.controlsLocked).toBe(false);
    prompt = g.collect().find((i) => i.id === `character:${stone.id}`);
    expect(prompt?.prompt).toMatch(/Revive/);
    prompt!.onInteract();
    expect(g.toasts.at(-1)).toMatch(/Cannot revive/);
    g.researched.add('revival_science'); g.inv.set('thaw_tonic', 1);
    g.collect().find((i) => i.id === `character:${stone.id}`)!.onInteract();
    expect(g.player.controlsLocked).toBe(true);
    g.frame(60 * 9);
    expect(g.mod.petrified.statusOf(stone.id)).toBe('revived');
    expect(g.inv.get('thaw_tonic')).toBe(0); expect(g.villagers).toHaveLength(1); expect(g.player.controlsLocked).toBe(false);
    g.frame(5);
    const talk = g.collect().find((i) => i.id.startsWith('character:talk:'));
    expect(talk?.prompt).toMatch(/Talk to/);
    talk!.onInteract(); expect([...g.inv.values()].some((n) => n > 0)).toBe(true);

    const ruin = g.mod.exploration.sites.find((s) => s.kind === 'ruin')!;
    g.player.teleportTo(ruin.x, ruin.z); g.frame(30);
    expect(g.mod.exploration.isDiscovered(ruin.id)).toBe(true);
    const cache = g.mod.exploration.sites.find((s) => s.kind === 'cache')!;
    g.player.teleportTo(cache.x, cache.z); g.frame(5);
    g.collect().find((i) => i.id === `character:${cache.id}`)!.onInteract();
    expect(g.mod.exploration.isSearched(cache.id)).toBe(true);
    const crate = g.mod.exploration.crates[0]!;
    g.player.teleportTo(crate.x, crate.z); g.frame(5);
    g.collect().find((i) => i.id === `character:${crate.id}`)!.onInteract();
    expect(g.mod.carrying).toBe(true); expect(g.player.carrying).toBe(true);
    g.collect().find((i) => i.id === 'character:deliver')!.onInteract();
    expect(g.mod.carrying).toBe(false); expect(g.stock.size).toBeGreaterThan(0);

    g.vitals.state.dead = true; g.events.emit('player:died' as never, { cause: 'test' } as never);
    g.frame(60 * 2); expect(g.avatar.anim.isDead).toBe(true); expect(g.player.controlsLocked).toBe(true);
    g.frame(60 * 6);
    expect(g.avatar.anim.isDead).toBe(false); expect(g.vitals.state.dead).toBe(false);
    g.frame(60 * 3); expect(g.player.controlsLocked).toBe(false); expect(g.player.breath).toBe(1);
    g.mod.dispose();
  });

  it('persists appearance, camera settings and progress; old or corrupt saves still load', () => {
    const g = boot();
    g.mod.setAppearance({ hairStyle: 'long', skinTone: 4, height: 1.05, name: 'Ash' });
    expect(g.avatar.currentAppearance.hairStyle).toBe('long');
    expect(g.dom.storage.get('emberwake.appearance.v1')).toContain('long');
    const stone = g.mod.petrified.defs[0]!;
    g.mod.petrified.discover(stone.id);
    const saved = JSON.parse(JSON.stringify(g.mod.serialize()));
    g.mod.reset(); expect(g.mod.petrified.statusOf(stone.id)).toBe('hidden');
    g.mod.deserialize(saved);
    expect(g.mod.petrified.statusOf(stone.id)).toBe('discovered');
    expect(g.mod.appearance.name).toBe('Ash');
    for (const bad of [undefined, null, 7, 'x', {}, { appearance: 5, exploration: 'no', petrified: [] }]) { g.mod.reset(); expect(() => g.mod.deserialize(bad)).not.toThrow(); }
  });

  it('restores camera sensitivity, inversion and zoom from storage, and clamps bad values', () => {
    const h = boot({ storage: { 'emberwake.camera.v1': JSON.stringify({ sensitivity: 1.8, invertY: true, zoom: 7 }) } });
    expect(h.player.rig.sensitivity).toBe(1.8); expect(h.player.rig.invertY).toBe(true); expect(h.player.rig.targetDistance).toBe(7);
    const bad = boot({ storage: { 'emberwake.camera.v1': JSON.stringify({ sensitivity: 99, zoom: -4 }), 'emberwake.appearance.v1': '{not json' } });
    expect(bad.player.rig.sensitivity).toBe(2.5); expect(bad.player.rig.targetDistance).toBe(2.2);
    expect(bad.mod.appearance.hairStyle).toBeDefined();
    h.mod.dispose(); bad.mod.dispose();
  });

  it('applies fall damage above the safe landing speed and none below it', () => {
    const g = boot();
    g.player.impactSpeed = FALL_SAFE_SPEED - 1; g.mod.fixedUpdate(1 / 60);
    expect(g.damage).toHaveLength(0);
    g.player.impactSpeed = 30; g.mod.fixedUpdate(1 / 60);
    expect(g.damage[0]?.[1]).toBe('fall'); expect(g.damage[0]?.[0]).toBeCloseTo((30 - FALL_SAFE_SPEED) * 4, 5);
    expect(g.player.impactSpeed).toBe(0);
  });

  it('really falls from a height in the controller and reports the impact', () => {
    const g = boot();
    g.player.teleportTo(0, 0, 40);
    for (let i = 0; i < 240 && g.player.impactSpeed === 0; i++) g.player.step(1 / 60, 0, 0, false, false);
    expect(g.player.impactSpeed).toBeGreaterThan(FALL_SAFE_SPEED);
  });

  it('crouching lowers the wildlife notice multiplier and sprinting raises it', () => {
    const g = boot();
    g.player.motor.crouched = true; g.mod.fixedUpdate(1 / 60); expect(g.wildlife.stealth).toBeLessThan(0.6);
    g.player.motor.crouched = false; g.player.motor.sprinting = true; g.mod.fixedUpdate(1 / 60); expect(g.wildlife.stealth).toBeGreaterThan(1);
    g.player.motor.sprinting = false; g.mod.fixedUpdate(1 / 60); expect(g.wildlife.stealth).toBe(1);
  });

  it('drains breath while diving, drowns at zero, and recovers on the surface', () => {
    const g = boot({ lake: true });
    g.player.teleportTo(70, 0); expect(g.player.motor.swimming).toBe(true);
    for (let i = 0; i < 60 * 40 && g.player.breath > 0; i++) { g.player.step(1 / 60, 0, 0, false, false, true); g.mod.fixedUpdate(1 / 60); }
    expect(g.player.diving).toBe(true); expect(g.player.submerged).toBe(true); expect(g.player.breath).toBe(0);
    for (let i = 0; i < 30; i++) { g.player.step(1 / 60, 0, 0, false, false, true); g.mod.fixedUpdate(1 / 60); }
    expect(g.damage.some(([, c]) => c === 'drowning')).toBe(true);
    for (let i = 0; i < 60 * 8; i++) { g.player.step(1 / 60, 0, 0, false, false, false); g.mod.fixedUpdate(1 / 60); }
    expect(g.player.submerged).toBe(false); expect(g.player.breath).toBeGreaterThan(0.9);
  });

  it('blocks walking through completed buildings and clears traversal state on respawn', () => {
    const g = boot();
    g.structures.push({ complete: true, blueprintId: 'wooden_house', position: { x: 0, y: 3, z: -6 }, rotationY: 0 });
    g.frame(20);
    g.player.teleportTo(0, 0);
    for (let i = 0; i < 240; i++) g.player.step(1 / 60, 0, 1, true, false);
    expect(g.player.motor.z).toBeGreaterThan(-3.8); // stopped at the wall (house spans z -8..-4, plus body radius)
    expect(g.player.motor.z).toBeLessThan(-3);
    g.player.carrying = true; g.player.breath = 0.2; g.player.respawn();
    expect(g.player.carrying).toBe(false); expect(g.player.breath).toBe(1); expect(g.player.traversal.active).toBe(false);
  });

  it('keeps the underwater overlay and breath bar elements in the UI and removes them on dispose', () => {
    const g = boot();
    const count = (): number => g.dom.root.children.length;
    expect(count()).toBeGreaterThanOrEqual(5);
    g.mod.dispose();
    expect(count()).toBe(0);
    expect(FakeElement).toBeDefined();
  });
});
