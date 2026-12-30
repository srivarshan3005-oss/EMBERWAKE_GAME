import * as THREE from 'three';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { EventBus } from '@/core/EventBus';
import { Tokens } from '@/shared/tokens';
import { CharacterModule } from '@/character/CharacterModule';
import { PlayerController, PlayerAvatarToken } from '@/player/PlayerModule';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import type { Interactable } from '@/shared/contracts/interaction';
import { installFakeDom } from './fakeDom';

/** Boots a real CharacterModule in a minimal game context (copied from module.test.ts, plus an optional graphics service). */
export function bootCharacter(opts: { lake?: boolean; storage?: Record<string, string>; graphics?: { tier: string; resolutionScale: number } } = {}) {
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
  if (opts.graphics) services.register(Tokens.Graphics, opts.graphics as never);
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
