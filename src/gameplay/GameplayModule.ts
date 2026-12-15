import type { GameplayPorts, SaveContributor } from './contracts/ports';
import { distance2D, type Vec3 } from './contracts/types';
import { BLUEPRINT_DEFS } from './data/blueprints';
import { CROP_DEFS } from './data/crops';
import { EXPERIMENT_DEFS } from './data/experiments';
import { ITEM_DEFS } from './data/items';
import { RESOURCE_NODE_DEFS } from './data/nodes';
import { RECIPE_DEFS } from './data/recipes';
import { TECH_DEFS } from './data/tech';
import { ConstructionSystem } from './construction/construction';
import { CraftingSystem } from './crafting/crafting';
import { FarmingSystem } from './farming/farming';
import { Inventory } from './inventory/inventory';
import { ItemRegistry } from './inventory/items';
import { ResourceNodeManager, GATHER_RANGE } from './resources/resourceNodes';
import { ScienceSystem } from './science/science';
import { SettlementSystem } from './settlement/settlement';
import { collectWorkOrders, type WorkOrder } from './settlement/workOrders';
import { VitalsSystem } from './survival/vitals';
import { asRecord, asNumber } from './util/errors';

export const GAMEPLAY_SAVE_ID = 'gameplay';
export const GAMEPLAY_SAVE_VERSION = 1;
export const PLAYER_INVENTORY_SLOTS = 30;
export const INTERACT_RANGE = 4.5;
const MAX_DT = 5;

export interface GameplayOptions {
  /** World seed used for deterministic resource placement. */
  seed: number;
  inventorySlots?: number;
}

export type GameplayAction =
  | { type: 'gather' }
  | { type: 'build' }
  | { type: 'refuel' }
  | { type: 'plant'; cropId: string }
  | { type: 'water' }
  | { type: 'fertilize' }
  | { type: 'harvest' }
  | { type: 'clear' }
  | { type: 'demolish' };

export type ActionResult = { ok: true; detail?: string } | { ok: false; reason: string };

export interface Interactable {
  id: string;
  kind: 'resource' | 'structure';
  label: string;
  position: Vec3;
  /** Action types that can meaningfully be attempted now. */
  actions: GameplayAction['type'][];
}

export interface GameplayStats {
  itemsGathered: number;
  itemsCrafted: number;
  structuresBuilt: number;
  cropsHarvested: number;
  techsResearched: number;
  experimentsRun: number;
  deaths: number;
}

export interface GameplayPerformOptions {
  /** Multiplayer host applies a peer-approved action without spending the host's private vitals. */
  bypassVitals?: boolean;
}

export interface GameplayApi {
  readonly items: ItemRegistry;
  readonly inventory: Inventory;
  readonly vitals: VitalsSystem;
  readonly resources: ResourceNodeManager;
  readonly crafting: CraftingSystem;
  readonly construction: ConstructionSystem;
  readonly farming: FarmingSystem;
  readonly settlement: SettlementSystem;
  readonly science: ScienceSystem;
  readonly stats: Readonly<GameplayStats>;
  /** Advance all systems by `dt` seconds of game time. Call once per frame from the game loop. */
  update(dt: number): void;
  /** Reseeds random gameplay streams for a new world and refreshes the fresh-save baseline. */
  reseedWorld(seed: number): void;
  getInteractables(pos: Vec3, radius?: number): Interactable[];
  perform(targetId: string, action: GameplayAction, actorPosition?: Vec3, options?: GameplayPerformOptions): ActionResult;
  /** Serializable host-owned state used by co-op replication; excludes per-player vitals. */
  serializeSharedState(): unknown;
  /** Restores shared simulation state while preserving this client's own survival vitals. */
  restoreSharedState(data: unknown): void;
  consume(itemId: string): ActionResult;
  drink(): ActionResult;
  refillWaterSkin(): ActionResult;
  getWorkOrders(): WorkOrder[];
  /** Stops listening to the event bus. Call when tearing the game down. */
  dispose(): void;
}

/** Composition root. The only place where gameplay systems learn about each other. */
export function createGameplay(ports: GameplayPorts, options: GameplayOptions): GameplayApi {
  const { events, world, environment, player } = ports;
  const items = new ItemRegistry(ITEM_DEFS);

  // Late-bound references break the construction <-> science <-> settlement construction cycle.
  // Declared before assignment on purpose: the closures below must be able to reference them.
  /* eslint-disable prefer-const */
  let settlement!: SettlementSystem;
  let science!: ScienceSystem;
  /* eslint-enable prefer-const */

  const inventory = new Inventory('player', options.inventorySlots ?? PLAYER_INVENTORY_SLOTS, items, (itemId, delta, total) =>
    events.emit('inventory:changed', { owner: 'player', itemId, delta, total }),
  );
  const storageChanged = (owner: string, itemId: string, delta: number, total: number): void =>
    events.emit('inventory:changed', { owner, itemId, delta, total });

  const unlocks = {
    isRecipeUnlocked: (id: string) => science.isRecipeUnlocked(id),
    isBlueprintUnlocked: (id: string) => science.isBlueprintUnlocked(id),
    isCropUnlocked: (id: string) => science.isCropUnlocked(id),
  };
  const shelter = {
    getWarmthBonusC: (p: Vec3) => settlement.getWarmthBonusC(p),
    isSheltered: (p: Vec3) => settlement.isSheltered(p),
  };
  const stationQuery = { getAvailableStations: (p: Vec3) => settlement.getAvailableStations(p) };

  const vitals = new VitalsSystem(shelter, events);
  const resources = new ResourceNodeManager(RESOURCE_NODE_DEFS, items, world, events, options.seed);
  const construction = new ConstructionSystem(
    BLUEPRINT_DEFS, items, world, events, unlocks.isBlueprintUnlocked,
    (box) => resources.hasActiveNodeIn(box.minX, box.minZ, box.maxX, box.maxZ), 'storage', storageChanged,
  );
  settlement = new SettlementSystem(construction, events);
  const crafting = new CraftingSystem(RECIPE_DEFS, items, inventory, stationQuery, unlocks, player, events);
  const farming = new FarmingSystem(
    CROP_DEFS, construction, world, environment,
    { getMoistureDrainMultiplier: (p) => settlement.getMoistureDrainMultiplier(p) * (environment.getSoilMoistureDrainMultiplier?.(p) ?? 1) }, unlocks, events, options.seed,
  );
  science = new ScienceSystem(
    TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, inventory, (st) => settlement.hasStation(st), events,
    (specs) => crafting.deliver(specs),
  );

  const stats: GameplayStats = {
    itemsGathered: 0, itemsCrafted: 0, structuresBuilt: 0, cropsHarvested: 0, techsResearched: 0, experimentsRun: 0, deaths: 0,
  };

  // ---- Event wiring (gameplay-internal reactions) ----
  const subs = [
    events.on('resource:gathered', (e) => {
      stats.itemsGathered += e.amount;
      science.awardDiscovery(`item:${e.itemId}`, 'item', 0.5);
    }),
    events.on('craft:completed', (e) => {
      stats.itemsCrafted += e.outputs.reduce((n, o) => n + o.count, 0);
      science.awardDiscovery(`recipe:${e.recipeId}`, 'recipe', 1);
    }),
    events.on('structure:completed', (e) => {
      stats.structuresBuilt++;
      settlement.refresh();
      science.awardDiscovery(`structure:${e.blueprintId}`, 'structure', 1.5);
    }),
    events.on('structure:demolished', (e) => {
      farming.onStructureRemoved(e.structureId);
      settlement.refresh();
    }),
    events.on('crop:harvested', (e) => {
      stats.cropsHarvested++;
      science.awardDiscovery(`crop:${e.cropId}`, 'crop', 1.5);
    }),
    events.on('research:completed', () => {
      stats.techsResearched++;
    }),
    events.on('experiment:completed', () => {
      stats.experimentsRun++;
    }),
    events.on('player:died', () => {
      stats.deaths++;
    }),
  ];

  // ---- Actions ----
  const consume = (itemId: string): ActionResult => {
    if (vitals.state.dead) return { ok: false, reason: 'dead' };
    if (!items.has(itemId)) return { ok: false, reason: 'unknown_item' };
    const effect = items.get(itemId).consumable;
    if (!effect) return { ok: false, reason: 'not_consumable' };
    if (!inventory.remove(itemId, 1)) return { ok: false, reason: 'missing_item' };
    vitals.applyConsumable(effect);
    events.emit('item:consumed', { itemId });
    return { ok: true };
  };

  const near = (pos: Vec3, range: number, actor: Vec3): boolean => distance2D(pos, actor) <= range;

  const perform = (targetId: string, action: GameplayAction, actorPosition?: Vec3, options: GameplayPerformOptions = {}): ActionResult => {
    if (!options.bypassVitals && vitals.state.dead) return { ok: false, reason: 'dead' };
    const actor = actorPosition ?? player.getPosition();
    const node = resources.getNode(targetId);
    if (node) {
      if (action.type !== 'gather') return { ok: false, reason: 'invalid_action' };
      if (!options.bypassVitals && !vitals.spendStamina(2)) return { ok: false, reason: 'exhausted' };
      const r = resources.gather(targetId, actor, inventory);
      return r.ok ? { ok: true, detail: r.depleted ? 'depleted' : 'struck' } : { ok: false, reason: r.reason };
    }
    const s = construction.getStructure(targetId);
    if (!s) return { ok: false, reason: 'unknown_target' };
    if (action.type !== 'demolish' && !near(s.position, INTERACT_RANGE, actor)) return { ok: false, reason: 'out_of_range' };
    switch (action.type) {
      case 'build': {
        if (!options.bypassVitals && !vitals.spendStamina(3)) return { ok: false, reason: 'exhausted' };
        const r = construction.addWork(targetId, 1);
        return r.ok ? { ok: true, detail: r.completed ? 'completed' : 'progress' } : { ok: false, reason: r.reason };
      }
      case 'refuel': {
        const r = construction.addFuel(targetId, inventory);
        return r.ok ? { ok: true } : { ok: false, reason: r.reason };
      }
      case 'plant': { const r = farming.plant(targetId, action.cropId, inventory); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
      case 'water': { const r = farming.waterWithSkin(targetId, inventory); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
      case 'fertilize': { const r = farming.fertilize(targetId, inventory); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
      case 'harvest': { const r = farming.harvest(targetId, inventory); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
      case 'clear': { const r = farming.clearWithered(targetId); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; }
      case 'demolish': {
        if (!near(s.position, INTERACT_RANGE * 2, actor)) return { ok: false, reason: 'out_of_range' };
        const r = construction.demolish(targetId, inventory);
        return r.ok ? { ok: true } : { ok: false, reason: r.reason };
      }
      default:
        return { ok: false, reason: 'invalid_action' };
    }
  };

  const getInteractables = (pos: Vec3, radius = INTERACT_RANGE): Interactable[] => {
    const out: Interactable[] = [];
    for (const n of resources.getNodesNear(pos, Math.min(radius, GATHER_RANGE * 2))) {
      out.push({ id: n.id, kind: 'resource', label: resources.getDef(n.defId).name, position: n.position, actions: ['gather'] });
    }
    for (const s of construction.getStructuresNear(pos, radius)) {
      const bp = construction.getBlueprint(s.blueprintId);
      if (!bp) continue;
      const actions: GameplayAction['type'][] = ['demolish'];
      if (!s.complete) actions.unshift('build');
      else {
        if (bp.provides.fuelCapacity) actions.unshift('refuel');
        if (bp.id === 'farm_plot') {
          const stage = farming.getStage(s.id);
          if (stage === 'empty') actions.unshift('plant', 'fertilize');
          else if (stage === 'ripe') actions.unshift('harvest');
          else if (stage === 'withered') actions.unshift('clear');
          else actions.unshift('water', 'fertilize');
        }
      }
      out.push({ id: s.id, kind: 'structure', label: bp.name + (s.complete ? '' : ' (under construction)'), position: s.position, actions });
    }
    return out;
  };

  // ---- Save contributor ----
  const warnings: string[] = [];
  let freshBaseline: unknown;
  const contributor: SaveContributor = {
    id: GAMEPLAY_SAVE_ID,
    version: GAMEPLAY_SAVE_VERSION,
    serialize: () => ({
      inventory: inventory.serialize(), vitals: vitals.serialize(), resources: resources.serialize(),
      crafting: crafting.serialize(), construction: construction.serialize(), farming: farming.serialize(),
      science: science.serialize(), settlement: settlement.serialize(), stats: { ...stats },
    }),
    reset: () => {
      if (freshBaseline === undefined) throw new Error('Gameplay fresh-state baseline was not initialized');
      contributor.deserialize(freshBaseline, GAMEPLAY_SAVE_VERSION);
    },
    deserialize: (data, savedVersion) => {
      if (savedVersion !== GAMEPLAY_SAVE_VERSION) throw new Error(`Unsupported gameplay save version ${savedVersion}`);
      const r = asRecord(data, 'gameplay');
      // Snapshot so that a failure in any subsystem rolls the whole module back.
      const backup = contributor.serialize();
      try {
        warnings.length = 0;
        inventory.restore(r.inventory, warnings);
        vitals.restore(r.vitals);
        resources.restore(r.resources);
        crafting.restore(r.crafting);
        construction.restore(r.construction, warnings);
        farming.restore(r.farming);
        science.restore(r.science, warnings);
        const st = asRecord(r.stats, 'stats');
        for (const k of Object.keys(stats) as (keyof GameplayStats)[]) stats[k] = asNumber(st[k], `stats.${k}`, 0);
        settlement.restore(r.settlement);
      } catch (err) {
        const b = backup as Record<string, unknown>;
        inventory.restore(b.inventory);
        vitals.restore(b.vitals);
        resources.restore(b.resources);
        crafting.restore(b.crafting);
        construction.restore(b.construction);
        farming.restore(b.farming);
        science.restore(b.science);
        settlement.restore(b.settlement);
        Object.assign(stats, b.stats);
        throw err;
      }
    },
  };
  ports.saves.register(contributor);

  settlement.refresh();
  // Capture the post-initialization state, not an empty pre-refresh settlement snapshot.
  // SaveManager.resetAll() uses this baseline for New Journey and for absent save sections.
  freshBaseline = JSON.parse(JSON.stringify(contributor.serialize())) as unknown;

  return {
    items, inventory, vitals, resources, crafting, construction, farming, settlement, science, stats,
    reseedWorld(seed: number): void {
      resources.reseed(seed);
      farming.reseed(seed);
      // The next New Journey reset must restore this seed's streams, not the app boot seed.
      freshBaseline = JSON.parse(JSON.stringify(contributor.serialize())) as unknown;
    },
    serializeSharedState(): unknown {
      const full = contributor.serialize() as Record<string, unknown>;
      const shared = { ...full };
      delete shared.vitals;
      return JSON.parse(JSON.stringify(shared)) as unknown;
    },
    restoreSharedState(data: unknown): void {
      const shared = asRecord(data, 'sharedGameplay');
      const local = contributor.serialize() as Record<string, unknown>;
      // Health, hunger, thirst, temperature and stamina are per-player, not shared party data.
      contributor.deserialize({ ...shared, vitals: local.vitals }, GAMEPLAY_SAVE_VERSION);
    },
    update(dtRaw: number): void {
      const dt = Math.min(Math.max(dtRaw, 0), MAX_DT);
      if (dt === 0) return;
      const pos = player.getPosition();
      vitals.update(dt, { position: pos, ambientC: environment.getAmbientTemperatureC(pos), raining: environment.isRainingAt(pos) });
      resources.update(dt);
      construction.update(dt);
      crafting.update(dt);
      farming.update(dt);
      science.update(dt);
    },
    getInteractables,
    perform,
    consume,
    drink(): ActionResult {
      const p = player.getPosition();
      const kind = world.getWaterKindAt(p.x, p.z);
      if (kind === 'none') return { ok: false, reason: 'no_water_here' };
      vitals.drink(kind);
      return { ok: true, detail: kind };
    },
    refillWaterSkin(): ActionResult {
      const p = player.getPosition();
      if (world.getWaterKindAt(p.x, p.z) !== 'fresh' && !settlement.isNearWaterSource(p)) return { ok: false, reason: 'no_fresh_water' };
      return inventory.refillContainers() > 0 ? { ok: true } : { ok: false, reason: 'nothing_to_refill' };
    },
    getWorkOrders: () => collectWorkOrders(construction, farming),
    dispose(): void {
      for (const off of subs) off();
    },
  };
}
