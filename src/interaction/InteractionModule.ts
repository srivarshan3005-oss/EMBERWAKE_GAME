import { E_TIER } from './priority';
import { InteractionSystem } from './InteractionSystem';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Interactable } from '@/shared/contracts/interaction';
import type { WorldFeature } from '@/shared/contracts/world';
import type { FeatureKind } from '@/shared/types';
import { Tokens } from '@/shared/tokens';
import { MultiplayerToken } from '@/multiplayer/MultiplayerContract';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { ActionResult, GameplayAction, Interactable as GameplayTarget } from '@/gameplay/GameplayModule';

const LABELS: Readonly<Record<FeatureKind, string>> = {
  tree: 'tree',
  rock: 'rock',
  bush: 'bush',
  reed: 'reeds',
  ore_outcrop: 'mineral outcrop',
  ruin_pillar: 'ancient pillar',
  cactus: 'cactus',
};

/** Maps gameplay-owned targets onto the foundation E-key interaction contract. */
export function toGameplayInteractable(
  target: GameplayTarget,
  perform: (targetId: string, action: GameplayAction) => ActionResult,
  notify: (message: string, kind: 'success' | 'warning') => void,
): Interactable | null {
  if (target.kind === 'resource') {
    return {
      id: `gameplay:${target.id}`,
      position: target.position,
      radius: 3.5,
      prompt: `${target.verb ?? 'Gather'} ${target.label}${target.needsTool ? ` (needs ${target.needsTool})` : ''}`,
      priority: E_TIER.gather,
      onInteract: () => {
        const result = perform(target.id, { type: 'gather' });
        const message = result.ok
          ? (result.detail === 'depleted' ? `${target.label} gathered.` : `Collected from ${target.label}.`)
          : (result.reason === 'wrong_tool' && target.needsTool ? `You need ${target.needsTool === 'axe' ? 'an axe' : 'a ' + target.needsTool} for the ${target.label}.` : `Cannot gather: ${result.reason.replace(/_/g, ' ')}.`);
        notify(message, result.ok ? 'success' : 'warning');
      },
    };
  }

  const action = target.actions.includes('build') ? 'build'
    : target.actions.includes('harvest') ? 'harvest'
    : target.actions.includes('water') ? 'water'
    : target.actions.includes('plant') ? 'plant'
    : target.actions.includes('refuel') ? 'refuel'
    : target.actions.includes('fertilize') ? 'fertilize'
    : target.actions.includes('clear') ? 'clear'
    : target.actions.includes('repair') ? 'repair'
    : target.actions.includes('rest') ? 'rest'
    : target.actions.includes('upgrade') ? 'upgrade' : null;
  if (!action) return null;

  return {
    id: `gameplay:${target.id}`,
    position: target.position,
    radius: 3.2,
    prompt: `${action === 'build' ? 'Build' : action.charAt(0).toUpperCase() + action.slice(1)} ${target.label}`,
    priority: action === 'build' ? E_TIER.buildSite : E_TIER.building,
    onInteract: () => {
      const payload = (action === 'plant' ? { type: 'plant', cropId: 'millet' } : { type: action }) as GameplayAction;
      const result = perform(target.id, payload);
      notify(result.ok ? (result.detail ?? `${action} completed.`) : `Cannot ${action}: ${result.reason.replace(/_/g, ' ')}.`, result.ok ? 'success' : 'warning');
    },
  };
}

export class InteractionModule implements GameModule {
  readonly id = 'interaction';
  readonly dependsOn = ['world', 'player', 'input', 'gameplay'] as const;
  private ctx!: GameContext;
  private system!: InteractionSystem;
  private readonly cache = new WeakMap<WorldFeature, Interactable>();
  private readonly nearby: WorldFeature[] = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.system = new InteractionSystem({
      onFocusChanged: (f) => ctx.events.emit('interaction:focusChanged', { id: f?.id ?? null, prompt: f?.prompt ?? null }),
      onPerformed: (f) => ctx.events.emit('interaction:performed', { id: f.id }),
    });
    ctx.services.register(Tokens.Interaction, this.system);

    // Gameplay structures share the same E-to-interact path as world resources.
    const gameplay = ctx.services.get(GameplayApiToken);
    this.system.registerProvider({
      id: 'gameplay-structures',
      collect: (origin, radius, out) => {
        for (const target of gameplay.getInteractables(origin, radius)) {
          const mapped = toGameplayInteractable(
            target,
            (targetId, action) => {
              const multiplayer = ctx.services.tryGet(MultiplayerToken);
              // Sleeping changes only the local player's own vitals, so guests perform it locally.
              if (multiplayer?.role === 'guest' && action.type !== 'rest') {
                if (!multiplayer.connected) return { ok: false, reason: 'duo_connection_unavailable' };
                const p = ctx.services.get(Tokens.Player).position;
                return multiplayer.requestAction(targetId, action, { x: p.x, y: p.y, z: p.z })
                  ? { ok: true, detail: 'Request sent to the session host.' }
                  : { ok: false, reason: 'duo_request_failed' };
              }
              return gameplay.perform(targetId, action);
            },
            (message, kind) => ctx.events.emit('ui:toast', { message, kind }),
          );
          if (mapped) out.push(mapped);
        }
      },
    });

    // World features are interactable by default; gathering (Claude 2) listens to 'world:featureInteracted'.
    const world = ctx.services.get(Tokens.World);
    this.system.registerProvider({
      id: 'world-features',
      collect: (origin, radius, out) => {
        this.nearby.length = 0;
        world.queryFeatures(origin.x, origin.z, radius, this.nearby);
        for (const f of this.nearby) out.push(this.forFeature(f));
      },
    });
  }

  private forFeature(f: WorldFeature): Interactable {
    let i = this.cache.get(f);
    if (!i) {
      const events = this.ctx.events;
      i = {
        id: f.id,
        position: { x: f.x, y: f.y, z: f.z },
        radius: 2.4 + f.scale * 0.5,
        prompt: `Examine ${LABELS[f.kind]}`,
        priority: f.kind === 'bush' || f.kind === 'reed' ? -1 : 0,
        onInteract: () => {
          if (events.listenerCount('world:featureInteracted') === 0) events.emit('ui:toast', { message: `You study the ${LABELS[f.kind]}.` });
          events.emit('world:featureInteracted', { feature: f });
        },
      };
      this.cache.set(f, i);
    }
    return i;
  }

  update(): void {
    const { services } = this.ctx;
    if (services.get(Tokens.Game).phase !== 'playing') return;
    const player = services.get(Tokens.Player);
    this.system.update(player.position, player.lookYaw);
    if (services.get(Tokens.Input).wasPressed('interact') && !player.controlsLocked) this.system.interact();
  }
}
