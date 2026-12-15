import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { createToken } from '@/core/ServiceRegistry';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { ClimateServiceToken } from '@/world/ClimateModule';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import { BLUEPRINT_DEFS } from '@/gameplay/data/blueprints';
import { ITEM_DEFS } from '@/gameplay/data/items';
import { RECIPE_DEFS } from '@/gameplay/data/recipes';
import { TECH_DEFS } from '@/gameplay/data/tech';
import { RevivalToken } from '@/revival/RevivalModule';
import { ROSTER_BY_ID } from '@/revival/roster';
import { ProgressionHub, SCIENCE_SAVE_ID, SCIENCE_SAVE_VERSION, migrateScienceSave, type HubGameplay } from './hub';
import { awardTeamXp, healerSkill, isPresent, operatorBonus, spawnRevivedVillager } from './people';
import type { PowerEnv } from './power';

export const ScienceProgressToken = createToken<ProgressionHub>('ScienceProgress');

declare module '@/shared/events' {
  interface GameEvents {
    'age:completed': { ageId: string; index: number };
    'revival:located': { siteId: string; name: string };
    'revival:recovered': { siteId: string; name: string };
    'revival:succeeded': { siteId: string; name: string; methodId?: string; chance?: number };
    'revival:failed': { siteId: string; name: string; methodId?: string; chance?: number };
    'production:completed': { structureId: string; recipeId?: string; outputs: { itemId: string; count: number }[] };
    'passive:produced': { structureId: string; itemId?: string; outputs: { itemId: string; count: number }[] };
  }
}

const SEA_BIOMES = new Set(['deep_water', 'shallows', 'beach']);

/** Connects the progression hub (ages, power, production, revival, lab) to the running game. */
export class ScienceProgressModule implements GameModule {
  readonly id = 'science-progress';
  readonly dependsOn = ['gameplay', 'civilization', 'world', 'player', 'save', 'game', 'climate', 'interaction', 'revival'] as const;
  private hub: ProgressionHub | null = null;
  private offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    const gameplay = ctx.services.get(GameplayApiToken);
    const world = ctx.services.get(Tokens.World);
    const player = ctx.services.get(Tokens.Player);
    const saves = ctx.services.get(Tokens.Save);
    const climate = ctx.services.get(ClimateServiceToken);
    const civ = ctx.services.get(CivilizationWorldToken);
    const stockpile = ctx.services.get(SettlementStockpileToken);
    const revival = ctx.services.get(RevivalToken);

    const nearFreshWater = (pos: { x: number; y: number; z: number }): boolean => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const x = pos.x + Math.cos(a) * 6, z = pos.z + Math.sin(a) * 6;
        if (world.isWater(x, z) && !SEA_BIOMES.has(world.getBiomeAt(x, z))) return true;
      }
      return false;
    };
    const env: PowerEnv = {
      daylight: () => world.clock.daylight,
      windMps: (pos) => climate.getAt(pos).windSpeedMps,
      hasFlowingWater: nearFreshWater,
      raining: (pos) => climate.getAt(pos).isRaining,
    };
    const emitter = ctx.events as unknown as { emit: (t: string, p: unknown) => void; on: (t: string, h: (p: unknown) => void) => () => void };

    const hub = new ProgressionHub({
      gameplay: gameplay as unknown as HubGameplay,
      recipes: RECIPE_DEFS, blueprints: BLUEPRINT_DEFS, techs: TECH_DEFS, items: ITEM_DEFS,
      stockpile, env,
      site: { isLand: (x, z) => !world.isWater(x, z) && world.getSlopeAt(x, z) <= 1.6, regionAt: (x, z) => world.getRegionAt(x, z) },
      nearFreshWater,
      player: { position: () => ({ x: player.position.x, y: player.position.y, z: player.position.z }), setSpeedModifier: (s, m) => player.setSpeedModifier(s, m) },
      day: () => world.clock.day + world.clock.hour / 24,
      freeHousing: () => Math.max(0, gameplay.settlement.getHousingCapacity() - civ.civ.villagers.population),
      workforce: {
        healerSkill: () => healerSkill(civ.civ.villagers),
        operatorBonus: () => operatorBonus(civ.civ.villagers),
        awardTeamXp: (skill, xp) => awardTeamXp(civ.civ.villagers, skill, xp),
      },
      spawnPerson: (site, at) => spawnRevivedVillager(civ.civ.villagers, site, at),
      personPresent: (site) => isPresent(civ.civ.villagers, site),
      population: () => civ.civ.villagers.population,
      emit: (type, payload) => emitter.emit(type, payload),
      notify: (message, kind) => ctx.events.emit('ui:toast', { message, kind }),
      signal: (type, payload) => civ.signal(type as 'science:discovered', payload as { id: string }),
      setFlag: (name) => civ.story.setFlag(name, true),
      // The petrified-humanity revival system is the one authority for waking people; the hub only follows it.
      externalRevival: {
        revivedCount: () => revival.revivedCount(),
        scholarCount: () => revival.revivedRecords().filter((r) => {
          const skills = ROSTER_BY_ID.get(r.characterId)?.skills ?? {};
          const science = skills.science ?? 0;
          return science > 0 && Object.values(skills).every((v) => (v ?? 0) <= science);
        }).length,
      },
    });
    this.hub = hub;
    hub.setWorldSeed(world.seed);
    ctx.services.register(ScienceProgressToken, hub);

    const saveable: Saveable = {
      saveId: SCIENCE_SAVE_ID, saveVersion: SCIENCE_SAVE_VERSION,
      serialize: () => hub.serialize(),
      deserialize: (data, version) => hub.restore(migrateScienceSave(data, version)),
      reset: () => hub.resetForSeed(world.seed),
    };
    saves.register(saveable);

    const on = (type: string, h: (p: unknown) => void): void => { this.offs.push(emitter.on(type, h)); };
    on('research:completed', (p) => hub.onResearchCompleted((p as { techId: string }).techId));
    on('craft:completed', (p) => { const d = p as { recipeId: string; outputs: { itemId: string; count: number }[] }; hub.onCrafted(d.recipeId, d.outputs); });
    on('structure:completed', (p) => hub.onStructureCompleted((p as { blueprintId: string }).blueprintId));
    on('structure:demolished', (p) => hub.onStructureRemoved((p as { structureId: string }).structureId));
    on('resource:gathered', (p) => { const d = p as { itemId: string; amount: number }; hub.onGathered(d.itemId, d.amount); });
    on('experiment:completed', () => hub.onExperiment());
    on('game:started', (p) => { const d = p as { seed: number; isNew: boolean }; hub.onGameStarted(d.seed, d.isNew); });
    on('revival:completed', (p) => hub.onPersonRevived((p as { name: string }).name));
    on('world:seedChanged', (p) => hub.resetForSeed((p as { seed: number }).seed));
  }

  fixedUpdate(dt: number): void { this.hub?.update(dt); }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hub?.dispose();
    this.hub = null;
  }
}
