import { CAMP_SANCTUARY_M, worldRegionPort, worldTribeSites } from './worldRegions';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { WorldSystem } from './world';
import type { CivDeps } from './context';
import type { ResourceKind } from './ports';
import type { Vec3 } from './types';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { createToken } from '@/core/ServiceRegistry';
import { Inventory } from '@/gameplay/inventory/inventory';
import { SettlementStockpile } from './stockpile';
import { WorkshopAutomation } from './workshops';
import { RECIPE_DEFS } from '@/gameplay/data/recipes';

export const CivilizationWorldToken = createToken<WorldSystem>('CivilizationWorld');
export const SettlementStockpileToken = createToken<SettlementStockpile>('SettlementStockpile');
export const WorkshopAutomationToken = createToken<WorkshopAutomation>('WorkshopAutomation');

export class FoundationCivilizationModule implements GameModule {
  readonly id = 'civilization';
  readonly dependsOn = ['gameplay', 'world', 'player', 'save', 'game'] as const;
  private ctx!: GameContext;
  private worldSystem: WorldSystem | null = null;
  private offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World);
    const player = ctx.services.get(Tokens.Player);
    const game = ctx.services.get(Tokens.Game);
    const saves = ctx.services.get(Tokens.Save);
    const gameplay = ctx.services.tryGet(GameplayApiToken);
    if (!gameplay) throw new Error('Gameplay API was not initialized before civilization');
    const settlementStockpile = new SettlementStockpile();
    const emit = (type: string, payload: unknown): void => {
      (ctx.events as unknown as { emit: (type: string, payload: unknown) => void }).emit(type, payload);
    };
    const on = (type: string, handler: (payload: unknown) => void): (() => void) =>
      (ctx.events as unknown as { on: (type: string, handler: (payload: unknown) => void) => () => void }).on(type, handler);

    const kindMatches = (kind: ResourceKind, nodeId: string): boolean => {
      const def = gameplay.resources.getDef(nodeId);
      const items = def.yields.map((y) => y.itemId);
      if (kind === 'wood') return items.includes('wood');
      if (kind === 'stone') return items.includes('stone');
      if (kind === 'fiber') return items.includes('plant_fiber') || items.includes('reed') || items.includes('flax_fiber');
      return items.some((i) => ['berries', 'tuber', 'raw_fish', 'raw_meat', 'millet'].includes(i));
    };
    const worldPort = {
      isWalkable: (p: Vec3) => !world.isWater(p.x, p.z) && world.getSlopeAt(p.x, p.z) <= 1.5,
      groundHeightAt: (x: number, z: number) => world.getHeightAt(x, z),
      findNearestResource: (kind: ResourceKind, from: Vec3, maxDistance: number) => {
        const candidates = gameplay.resources.getNodesNear(from, maxDistance)
          .filter((n) => kindMatches(kind, n.defId))
          .sort((a, b) => Math.hypot(a.position.x-from.x,a.position.z-from.z)-Math.hypot(b.position.x-from.x,b.position.z-from.z));
        const n = candidates[0];
        return n ? { id: n.id, kind, position: { ...n.position } } : null;
      },
      harvestNode: (nodeId: string, amount: number) => {
        const node = gameplay.resources.getNode(nodeId);
        if (!node || amount <= 0) return 0;
        const def = gameplay.resources.getDef(node.defId);
        const workerInventory = new Inventory(`worker:${node.id}`, 10, gameplay.items);
        if (def.tool) {
          const tier = def.tool.minTier;
          const toolId = def.tool.kind === 'axe'
            ? tier >= 3 ? 'iron_axe' : tier === 2 ? 'copper_axe' : 'stone_axe'
            : def.tool.kind === 'pickaxe'
              ? tier >= 3 ? 'iron_pickaxe' : tier === 2 ? 'copper_pickaxe' : 'stone_pickaxe'
              : 'wooden_spear';
          if (!gameplay.items.has(toolId)) return 0;
          workerInventory.add(toolId, 1);
        }
        const targetItems = node.defId === 'fallen_branches' || node.defId === 'broadleaf_tree'
          ? new Set(['wood'])
          : node.defId === 'loose_stones' || node.defId === 'stone_outcrop'
            ? new Set(['stone'])
            : node.defId === 'fiber_bush' || node.defId === 'reed_bed' || node.defId === 'wild_flax'
              ? new Set(['plant_fiber', 'reed', 'flax_fiber'])
              : new Set(['berries', 'tuber', 'raw_fish', 'raw_meat', 'millet']);
        let gathered = 0;
        const strikes = Math.max(1, Math.min(5, Math.floor(amount)));
        for (let i = 0; i < strikes; i++) {
          const result = gameplay.resources.gather(nodeId, node.position, workerInventory);
          if (!result.ok) break;
          for (const drop of result.yielded) {
            if (targetItems.has(drop.itemId)) gathered += drop.count;
            else settlementStockpile.add(drop.itemId, drop.count);
          }
        }
        return gathered;
      },
    };
    const stockpile = {
      count: (item: string) => settlementStockpile.count(item),
      add: (item: string, qty: number) => settlementStockpile.add(item, Math.max(0, Math.floor(qty))),
      remove: (item: string, qty: number) => settlementStockpile.remove(item, Math.floor(qty)),
    };
    const settlement = {
      storageLocation: () => {
        const s = gameplay.construction.getAll().find((x) => x.complete && x.storage);
        return s ? { ...s.position } : { ...player.position };
      },
      bedLocation: (_villagerId: string) => {
        const s = gameplay.construction.getAll().find((x) => x.complete && (gameplay.construction.getBlueprint(x.blueprintId)?.provides.housing ?? 0) > 0);
        return s ? { ...s.position } : null;
      },
      gatheringPlace: () => ({ ...world.spawnPoint }),
      farmPlots: () => gameplay.farming.listPlotIds().map((id) => {
        const s = gameplay.construction.getStructure(id);
        return { id, position: s ? { ...s.position } : { ...world.spawnPoint }, needsWork: gameplay.farming.getStage(id) !== 'ripe' };
      }),
      tendPlot: (plotId: string, effort: number) => {
        const stage = gameplay.farming.getStage(plotId);
        if (stage === 'ripe') {
          const workerInventory = new Inventory(`farmer:${plotId}`, 8, gameplay.items);
          const result = gameplay.farming.harvest(plotId, workerInventory);
          if (!result.ok) return null;
          const produced = result.yields[0];
          for (const extra of result.yields.slice(1)) settlementStockpile.add(extra.itemId, extra.count);
          return produced ? { item: produced.itemId, qty: produced.count } : null;
        }
        const r = gameplay.farming.water(plotId, Math.min(1, effort * 0.02));
        return r.ok ? { item: 'water', qty: 0 } : null;
      },
      constructionSites: () => gameplay.construction.getAll().filter((s) => !s.complete).map((s) => {
        const bp = gameplay.construction.getBlueprint(s.blueprintId);
        return { id: s.id, position: { ...s.position }, remainingWork: Math.max(0, (bp?.buildWork ?? 1) - s.workDone) };
      }),
      contributeLabor: (siteId: string, effort: number) => {
        gameplay.construction.addWork(siteId, effort);
        const s = gameplay.construction.getStructure(siteId);
        const bp = s ? gameplay.construction.getBlueprint(s.blueprintId) : undefined;
        return s && bp ? Math.max(0, bp.buildWork - s.workDone) : 0;
      },
    };
    const deps: CivDeps = {
      world: worldPort,
      stockpile,
      settlement,
      clock: { hourOfDay: () => world.clock.hour },
      events: { emit },
      player: { position: () => ({ ...player.position }) },
      housing: { capacity: () => gameplay.settlement.getHousingCapacity() },
      tech: { currentEra: () => ['survival','community','craftsmanship','metallurgy','engineering','scientific','electrical','industrial'].indexOf(game.era) + 1 },
    };
    // Regions are the walkable world's own, so animals, tribes, sites and visit credit match the ground underfoot.
    const regionLayout = worldRegionPort(world);
    this.worldSystem = new WorldSystem(deps, {
      seed: world.seed,
      dayLengthSeconds: world.clock.dayLengthSeconds,
      regions: regionLayout,
      tribeSites: worldTribeSites(regionLayout, world),
      // The player's settlement is at the start camp.
      settlementRegion: 'verdant_expanse',
      // New and respawned players start here; stripe cats and boar live in the same region.
      sanctuary: () => ({ x: world.spawnPoint.x, z: world.spawnPoint.z, radius: CAMP_SANCTUARY_M }),
    });
    this.offs.push(ctx.events.on('world:seedChanged', ({ seed }) => {
      this.worldSystem?.reseed(seed);
      this.worldSystem?.civ.setSites(worldTribeSites(regionLayout, world));
    }));
    ctx.services.register(CivilizationWorldToken, this.worldSystem);
    const workshopAutomation = new WorkshopAutomation(
      RECIPE_DEFS,
      stockpile,
      { find: (station) => {
        const structure = gameplay.construction.getAll().find((candidate) => {
          if (!candidate.complete) return false;
          const blueprint = gameplay.construction.getBlueprint(candidate.blueprintId);
          if (!(blueprint?.provides.stations?.includes(station) ?? false)) return false;
          return !blueprint?.provides.fuelCapacity || candidate.fuelSeconds > 0;
        });
        return structure ? { id: structure.id, station, position: { ...structure.position }, operational: true } : null;
      } },
      (recipeId) => gameplay.science.isRecipeUnlocked(recipeId),
      emit,
    );
    this.worldSystem.civ.villagers.attachWorkshop({
      nextOrder: (villagerId) => workshopAutomation.nextOrder(villagerId),
      completeOrder: (orderId, villagerId) => { workshopAutomation.completeOrder(orderId, villagerId); },
      releaseWorker: (villagerId) => workshopAutomation.releaseWorker(villagerId),
      pendingCount: () => workshopAutomation.pendingCount(),
    });
    ctx.services.register(WorkshopAutomationToken, workshopAutomation);
    const workshopSaveable: Saveable = {
      saveId: 'settlement-workshops',
      saveVersion: 1,
      serialize: () => workshopAutomation.serialize(),
      deserialize: (data) => workshopAutomation.deserialize(data),
      reset: () => workshopAutomation.reset(),
    };
    saves.register(workshopSaveable);
    const contributor = this.worldSystem;
    const saveable: Saveable = {
      saveId: contributor.key,
      saveVersion: contributor.version,
      serialize: () => contributor.serialize(),
      deserialize: (data) => contributor.deserialize(data as Parameters<typeof contributor.deserialize>[0]),
      reset: () => contributor.reset(),
    };
    saves.register(saveable);
    const stockpileSave: Saveable = {
      saveId: 'settlement-stockpile',
      saveVersion: 1,
      serialize: () => settlementStockpile.serialize(),
      deserialize: (data) => settlementStockpile.deserialize(data),
      reset: () => settlementStockpile.reset(),
    };
    saves.register(stockpileSave);
    ctx.services.register(SettlementStockpileToken, settlementStockpile);

    // Feed real gameplay events into civilization quests and apply wildlife attacks to player health.
    this.offs.push(on('research:completed', (p) => {
      const d = p as { techId?: string };
      this.worldSystem?.signal('science:discovered', { id: d.techId ?? 'research' });
    }));
    this.offs.push(on('experiment:completed', (p) => {
      const d = p as { experimentId?: string };
      this.worldSystem?.signal('science:discovered', { id: d.experimentId ?? 'experiment' });
    }));
    this.offs.push(on('structure:completed', (p) => {
      const d = p as { blueprintId?: string };
      this.worldSystem?.signal('construction:completed', { kind: d.blueprintId ?? 'structure' });
    }));
    this.offs.push(on('wildlife:playerAttack', (p) => {
      const d = p as { damage?: number; species?: string };
      gameplay.vitals.damage(Math.max(0, d.damage ?? 0), `wildlife:${d.species ?? 'animal'}`);
    }));
    this.offs.push(on('environment:hazardStarted', (p) => {
      const d = p as { kind?: string; region?: string; day?: number };
      if (d.kind === 'severe_storm' && this.worldSystem && !this.worldSystem.events.isActive('storm')) {
        // Reuse the existing civilization event effects: villagers slow down and recover rest
        // differently, trade routes become hazardous, and the world chronicle records the storm.
        this.worldSystem.events.start('storm', { severity: 2, durationDays: 1 });
      }
    }));
  }

  fixedUpdate(dt: number): void {
    this.worldSystem?.update(dt);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.worldSystem?.civ.villagers.attachWorkshop(undefined);
    this.worldSystem = null;
    this.ctx.services.unregister(WorkshopAutomationToken);
    this.ctx.services.unregister(CivilizationWorldToken);
    this.ctx.services.unregister(SettlementStockpileToken);
  }
}
