import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { createToken } from '@/core/ServiceRegistry';
import { GameplayActorToken, GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import * as THREE from 'three';
import type { Interactable } from '@/shared/contracts/interaction';
import { describeClueFailure, EXAMINE_RADIUS } from './clues';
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
  private markers = new Map<string, THREE.Mesh>();
  private markerTimer = 0;
  private clock = 0;
  private ctxWorld: { getHeightAt(x: number, z: number): number } | null = null;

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
      // In co-op the host runs a guest's request on the guest's behalf: every hub rule must see the guest's position, not the host's.
      player: { position: () => { const a = ctx.services.tryGet(GameplayActorToken)?.current(); return a ?? { x: player.position.x, y: player.position.y, z: player.position.z }; }, setSpeedModifier: (s, m) => player.setSpeedModifier(s, m) },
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
    this.ctxWorld = world;
    hub.setWorldSeed(world.seed);
    ctx.services.register(ScienceProgressToken, hub);

    const saveable: Saveable = {
      saveId: SCIENCE_SAVE_ID, saveVersion: SCIENCE_SAVE_VERSION,
      serialize: () => hub.serialize(),
      deserialize: (data, version) => hub.restore(migrateScienceSave(data, version)),
      reset: () => hub.resetForSeed(world.seed),
    };
    saves.register(saveable);

    // Evidence in the world: glowing markers once noticed, and an 'examine' prompt beside each.
    const interaction = ctx.services.get(Tokens.Interaction);
    const group = new THREE.Group(); group.name = 'science-evidence'; ctx.render.scene.add(group);
    const geo = new THREE.OctahedronGeometry(0.55);
    for (const d of hub.clues.all()) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.85 }));
      m.visible = false; m.userData.clueId = d.id; group.add(m); this.markers.set(d.id, m);
    }
    this.offs.push(() => { group.removeFromParent(); geo.dispose(); for (const m of this.markers.values()) (m.material as THREE.Material).dispose(); this.markers.clear(); });
    this.offs.push(interaction.registerProvider({
      id: 'science-evidence',
      collect: (origin, radius, out: Interactable[]) => {
        for (const d of hub.clues.all()) {
          if (hub.clues.isCollected(d.id)) continue;
          const at = hub.clues.placement(d.id); if (!at) continue;
          if (Math.hypot(at.x - origin.x, at.z - origin.z) > radius + EXAMINE_RADIUS) continue;
          const status = hub.clues.status(d.id, { isResearched: (t) => gameplay.science.isResearched(t) });
          out.push({
            id: `clue:${d.id}`, position: { x: at.x, y: world.getHeightAt(at.x, at.z) + 0.8, z: at.z }, radius: EXAMINE_RADIUS - 0.5, priority: 2,
            prompt: status === 'available' ? `Examine: ${d.title}` : `Examine: ${d.glimpse}`,
            onInteract: () => { const r = hub.examineClue(d.id); ctx.events.emit('ui:toast', r.ok ? { message: `${d.title}: +${r.knowledge} knowledge`, kind: 'success' } : { message: describeClueFailure(r.reason), kind: r.reason === 'request_sent_to_host' ? 'info' : 'warning' }); },
          });
        }
      },
    }));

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

  fixedUpdate(dt: number): void {
    this.hub?.update(dt);
    this.clock += dt; this.markerTimer += dt;
    const hub = this.hub; if (!hub) return;
    if (this.markerTimer >= 0.5) {
      this.markerTimer = 0;
      for (const [id, m] of this.markers) {
        const at = hub.clues.placement(id);
        const show = !!at && hub.clues.isNoticed(id) && !hub.clues.isCollected(id);
        m.visible = show;
        if (show && at) { const w = this.ctxWorld; m.position.set(at.x, (w ? w.getHeightAt(at.x, at.z) : 0) + 1.4, at.z); }
      }
    }
    for (const m of this.markers.values()) if (m.visible) { m.rotation.y = this.clock * 1.4; m.position.y += Math.sin(this.clock * 2) * 0.002; }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.hub?.dispose();
    this.hub = null;
  }
}
