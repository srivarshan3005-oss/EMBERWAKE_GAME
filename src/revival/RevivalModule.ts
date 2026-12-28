import { E_TIER } from '@/interaction/priority';
import { statueInteractable } from './statueInteractable';
import type { GameContext, GameModule, FrameInfo } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import type { Interactable, InteractableProvider } from '@/shared/contracts/interaction';
import { Tokens } from '@/shared/tokens';
import { createToken } from '@/core/ServiceRegistry';
import { GameplayActorToken, GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { PlayerPresenceToken } from './presence';
import { TECH_DEFS } from '@/gameplay/data/tech';
import { CivilizationWorldToken, SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldSystem } from '@/civilization/world';
import { Phase7SiegeToken } from '@/expansion/Phase7SiegeModule';
import { RevivalSystem, REVIVAL_SAVE_ID, REVIVAL_SAVE_VERSION, type RevivalPorts, type StructureView } from './RevivalSystem';
import { RevivalVisuals } from './RevivalVisuals';
import { RevivalPanel } from './RevivalPanel';
import { ROSTER_BY_ID } from './roster';

export const RevivalToken = createToken<RevivalSystem>('RevivalSystem');

declare module '@/shared/events' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface GameEvents {}
}

/** Petrified humanity, revival, characters, settlement restoration and story. Layered on top of the existing survival/civilization systems. */
export class RevivalModule implements GameModule {
  readonly id = 'revival';
  readonly dependsOn = ['gameplay', 'civilization', 'world', 'player', 'save', 'game', 'ui', 'input', 'interaction'] as const;
  private ctx!: GameContext;
  private system!: RevivalSystem;
  private visuals!: RevivalVisuals;
  private panel!: RevivalPanel;
  private offs: Array<() => void> = [];
  private siegeTimer = 0;
  private roadTimer = 0;
  private onRoad = false;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World);
    const player = ctx.services.get(Tokens.Player);
    const saves = ctx.services.get(Tokens.Save);
    const ui = ctx.services.get(Tokens.Ui);
    const input = ctx.services.get(Tokens.Input);
    const interaction = ctx.services.get(Tokens.Interaction);
    const api = ctx.services.get(GameplayApiToken);
    const civ = ctx.services.get(CivilizationWorldToken) as WorldSystem;
    const stock = ctx.services.get(SettlementStockpileToken);
    const emit = (type: string, payload: unknown): void => (ctx.events as unknown as { emit: (t: string, p: unknown) => void }).emit(type, payload);
    const on = (type: string, h: (p: unknown) => void): (() => void) => (ctx.events as unknown as { on: (t: string, h: (p: unknown) => void) => () => void }).on(type, h);

    const structureViews = (): StructureView[] => api.construction.getAll().map((s) => ({
      id: s.id, blueprintId: s.blueprintId, complete: s.complete, position: { ...s.position }, hp: s.hp, maxHp: api.construction.getBlueprint(s.blueprintId)?.maxHp ?? s.hp,
    }));
    const ports: RevivalPorts = {
      seed: () => world.seed,
      spawn: () => ({ ...world.spawnPoint }),
      isLand: (x, z) => !world.isWater(x, z) && world.getSlopeAt(x, z) <= 1.4,
      heightAt: (x, z) => world.getHeightAt(x, z),
      regionAt: (x, z) => world.getRegionAt(x, z),
      day: () => world.clock.day,
      hour: () => world.clock.hour,
      // In co-op the host runs a guest's request on the guest's behalf: proximity rules must use the guest's position, not the host's.
      playerPosition: () => ctx.services.tryGet(GameplayActorToken)?.current() ?? { ...player.position },
      attendees: () => [{ ...player.position }, ...(ctx.services.tryGet(PlayerPresenceToken)?.remotePositions() ?? [])],
      villagers: civ.civ.villagers,
      inventory: api.inventory,
      stockpile: stock,
      research: {
        isResearched: (id) => api.science.isResearched(id),
        completed: () => api.science.getCompletedTechs(),
        totalTechs: () => TECH_DEFS.length,
        grantKnowledge: (n) => api.science.grantKnowledge(n),
        award: (id, kind, k) => { api.science.awardDiscovery(id, kind, k); },
        active: () => api.science.getActiveResearch() !== null,
        accelerate: (dt) => api.science.update(dt),
        hasStation: (kind) => api.construction.getAll().some((s) => s.complete && (api.construction.getBlueprint(s.blueprintId)?.provides.stations?.includes(kind) ?? false)),
      },
      structures: {
        list: structureViews,
        addWork: (id, amount) => { api.construction.addWork(id, amount); },
        repair: (id, amount) => { const s = api.construction.getStructure(id); const bp = s && api.construction.getBlueprint(s.blueprintId); if (s && bp) s.hp = Math.min(bp.maxHp, s.hp + amount); },
        housing: () => api.settlement.getHousingCapacity(),
        gatheringPlace: () => ({ ...world.spawnPoint }),
        storage: () => { const s = api.construction.getAll().find((x) => x.complete && x.storage); return s ? { ...s.position } : { ...world.spawnPoint }; },
      },
      healPlayer: (amount) => api.vitals.heal(amount),
      emit,
      toast: (m, k) => ui.toast(m, k),
    };
    this.system = new RevivalSystem(ports);
    ctx.services.register(RevivalToken, this.system);

    const saveable: Saveable = {
      saveId: REVIVAL_SAVE_ID, saveVersion: REVIVAL_SAVE_VERSION,
      serialize: () => this.system.serialize(),
      deserialize: (data) => this.system.deserialize(data),
      reset: () => this.system.reset(),
    };
    saves.register(saveable);

    this.visuals = new RevivalVisuals();
    ctx.render.scene.add(this.visuals.root);
    input.bind('revival', ['KeyU']);
    this.panel = new RevivalPanel(ctx, this.system);

    const provider: InteractableProvider = {
      id: 'revival-people',
      collect: (origin, radius, out: Interactable[]) => {
        for (const s of this.system.allStatues()) {
          if (s.revived) continue;
          if (Math.hypot(s.position.x - origin.x, s.position.z - origin.z) > radius + 1.5) continue;
          out.push(statueInteractable(s, radius + 1.5, () => { this.system.examine(s.id); this.panel.open('sleepers', s.id); }, origin));
        }
        for (const v of civ.civ.villagers.list()) {
          if (!v.storyId || !ROSTER_BY_ID.has(v.storyId)) continue;
          if (Math.hypot(v.position.x - origin.x, v.position.z - origin.z) > radius + 1) continue;
          out.push({ id: `person:${v.id}`, position: v.position, radius: radius + 1, prompt: `Talk to ${v.name}`, priority: E_TIER.person, onInteract: () => this.panel.open('people', v.storyId) });
        }
      },
    };
    this.offs.push(interaction.registerProvider(provider));

    this.offs.push(on('experiment:completed', (p) => { const d = p as { experimentId?: string }; if (d.experimentId) this.system.noteExperiment(d.experimentId); }));
    this.offs.push(on('wildlife:killed', () => this.system.noteEvent('wildlife:killed')));
    this.offs.push(on('wildlife:domesticated', () => this.system.noteEvent('wildlife:domesticated')));
    this.offs.push(on('crop:harvested', (p) => { const d = p as { yields?: Array<{ itemId: string; count: number }> }; this.system.onCropHarvested(d.yields ?? []); }));
    this.offs.push(on('wildlife:playerAttack', () => { this.system.setDanger('predator', 25); this.panel.gate.noteAttack(); }));
    this.offs.push(on('resource:gathered', () => this.panel.gate.noteGather()));
    this.offs.push(on('interaction:performed', () => this.panel.gate.noteGather()));
    this.offs.push(on('environment:hazardStarted', () => this.system.setDanger('storm', 60)));
    this.offs.push(ctx.events.on('world:seedChanged', () => this.system.reseed()));
    this.offs.push(ctx.events.on('save:loaded', () => { this.system.reconcile(); this.system.refreshReport(); }));
  }

  fixedUpdate(dt: number): void {
    this.system.update(dt);
    this.siegeTimer += dt;
    if (this.siegeTimer >= 3) {
      this.siegeTimer = 0;
      const siege = this.ctx.services.tryGet(Phase7SiegeToken);
      const phase = siege?.getSnapshot().phase;
      if (phase && phase !== 'idle') this.system.setDanger('siege', 8);
    }
    this.roadTimer += dt;
    if (this.roadTimer >= 0.4) { this.roadTimer = 0; this.roadBoost(); }
  }

  /** Walking on a paved road is faster: a real, felt benefit of infrastructure. */
  private roadBoost(): void {
    const player = this.ctx.services.get(Tokens.Player);
    const near = this.system.isOnRoad(player.position);
    if (near !== this.onRoad) { this.onRoad = near; player.setSpeedModifier('revival-road', near ? 1.15 : 1); }
  }

  update(frame: FrameInfo): void {
    const p = this.ctx.services.get(Tokens.Player).position;
    this.visuals.sync(this.system.allStatues(), p.x, p.z, frame.realDt);
    this.panel.update(frame.realDt);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.ctx.render.scene.remove(this.visuals.root);
    this.visuals.dispose();
    this.panel.dispose();
    this.ctx.services.get(Tokens.Player).setSpeedModifier('revival-road', 1);
    this.ctx.services.unregister(RevivalToken);
  }
}

