import type { WorldSystem } from '@/civilization/world';
import { PLAYER_ID } from '@/civilization/relationships';
import { SPECIES_BY_ID } from '@/civilization/species';
import type { Vec3 } from '@/civilization/types';
import { DialogueEngine, evalNarrative } from './DialogueEngine';
import { ENCOUNTERS, type Encounter } from './encounters';
import { MAX_COMPANIONS, PROFILE_BY_STORY, PROFILES } from './profiles';
import { GENERIC_SITE_REWARD, SITE_REWARDS } from './rewards';
import { DIALOGUE_TREES } from './trees';
import { BOND_LEVELS, LOCAL_ACTOR, REMOTE_OPS, type DialogueTree, type DialogueView, type NarrativeEffect, type NarrativeSave, type RemoteOp } from './types';

export type AnnounceKind = 'event' | 'discovery' | 'community' | 'mission' | 'npc';
export interface NarrativeHooks {
  hour(): number;
  /** Position of the local player. */
  player(): Vec3 | null;
  /** Latest known position of any session actor (co-op). Defaults to the local player for LOCAL_ACTOR. */
  actorPosition?(actor: string): Vec3 | null;
  /** Connected co-op guests with their replicated positions (host only). Used so guests can discover story sites too. */
  remoteActors?(): ReadonlyArray<{ id: string; position: Vec3 }>;
  /** False on co-op guests: only the host (or a solo player) mutates story state. */
  authoritative?(): boolean;
  /** Local player's vital signs, and a way to change them (host-side companion first aid). */
  vitals?(): { health: number; hunger: number; thirst: number } | null;
  applyVitals?(delta: { health?: number; hunger?: number; thirst?: number }): void;
  announce?(kind: AnnounceKind, title: string, text: string): void;
  warn?(message: string): void;
}

export interface RemoteResult { ok: boolean; detail: string; view?: DialogueView | null }

export const NARRATIVE_SAVE_VERSION = 2 as const;
export const TALK_REACH = 9;
const COMPANION_FLAG = (story: string): string => `companion_${story}`;
const MAX_LIST = 2000;
const REACT_PERIOD = 1;
const CATCH_UP_DISTANCE = 45;
const STUCK_SECONDS = 5;
const COOLDOWN = { heal: 240, feed: 300, danger: 90, idle: 140 } as const;

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, MAX_LIST) : []);
const numMap = (v: unknown): Array<[string, number]> => (isRec(v) ? Object.entries(v).filter(([k, n]) => k.length <= 80 && typeof n === 'number' && Number.isFinite(n)).slice(0, MAX_LIST) as Array<[string, number]> : []);
const strMap = (v: unknown): Array<[string, string]> => (isRec(v) ? Object.entries(v).filter(([k, n]) => k.length <= 80 && typeof n === 'string' && n.length <= 120).slice(0, MAX_LIST) as Array<[string, string]> : []);

interface Follow { lastX: number; lastZ: number; stuck: number }

/**
 * The narrative layer on top of WorldSystem: branching dialogue with real consequences, relationship milestones,
 * companions, daily routines, discovery rewards and one-time story encounters. It owns no duplicate inventory, quest
 * or save logic: every effect is applied through WorldSystem, and its own small state is persisted under `narrative`.
 * In co-op, only the host (authoritative) mutates state; guests send validated requests through `handleRemote`.
 */
export class NarrativeSystem {
  readonly dialogue: DialogueEngine;
  private talked = new Map<string, number>();
  private lastTalkDay = new Map<string, number>();
  private encountersDone = new Set<string>();
  private milestones = new Set<string>();
  private siteRewards = new Set<string>();
  private companionOwner = new Map<string, string>();
  private follow = new Map<string, Follow>();
  private cooldowns = new Map<string, number>();
  private lastDay = -1;
  private clockT = 0; private reactT = 0; private barkIndex = 0;
  private threat: Vec3 | null = null;
  private npcOfSession = new Map<string, string>();

  constructor(private readonly world: WorldSystem, private readonly hooks: NarrativeHooks, trees: readonly DialogueTree[] = DIALOGUE_TREES, private readonly encounters: readonly Encounter[] = ENCOUNTERS) {
    this.dialogue = new DialogueEngine({
      query: world.view, hour: () => hooks.hour(), isCompanion: (s) => this.isCompanion(s),
      quest: (id) => { const q = world.quests.get(id); return q ? { status: q.status, stageId: q.stageId, awaitingChoice: q.awaitingChoice } : null; },
      apply: (e, src, actor) => this.apply(e, src, actor),
    }, trees);
    world.civ.villagers.setDirective((v) => this.directive(v));
  }

  dispose(): void { this.world.civ.villagers.setDirective(undefined); }
  private authoritative(): boolean { return this.hooks.authoritative?.() ?? true; }

  // ---- effects ---------------------------------------------------------------
  apply(e: NarrativeEffect, source: string, actor: string = LOCAL_ACTOR): void {
    if (!this.authoritative()) return; // guests never mutate story state
    try {
      if (e.t === 'companion') { this.setCompanion(e.story, e.on, actor); return; }
      if (e.t === 'accept') { this.world.quests.refresh(); this.world.acceptQuest(e.quest); return; }
      if (e.t === 'questChoice') {
        const q = this.world.quests.get(e.quest);
        if (q?.awaitingChoice) this.world.chooseQuest(e.quest, e.choice);
        return;
      }
      this.world.applyEffect(e, source);
    } catch (err) { this.hooks.warn?.(`narrative effect failed (${source}): ${String(err)}`); }
  }

  // ---- conversation ----------------------------------------------------------------
  /** True when this villager has authored dialogue (otherwise the generic composed lines are used). */
  canConverse(villagerId: string): boolean {
    const v = this.world.civ.villagers.get(villagerId);
    return !!v?.storyId && this.dialogue.hasTree(v.storyId);
  }

  /** Starts a conversation. The first talk of the day also counts toward relationship growth and talk-based quests. */
  startConversation(villagerId: string, actor: string = LOCAL_ACTOR): DialogueView | null {
    if (!this.authoritative()) return null;
    const v = this.world.civ.villagers.get(villagerId);
    if (!v?.storyId) return null;
    const view = this.dialogue.begin(v.storyId, actor);
    if (!view) return null;
    this.npcOfSession.set(actor, villagerId);
    const day = this.world.civ.day;
    if (this.lastTalkDay.get(v.storyId) !== day) {
      this.lastTalkDay.set(v.storyId, day);
      this.talked.set(v.storyId, (this.talked.get(v.storyId) ?? 0) + 1);
      this.world.civ.villagers.relationships.adjust(PLAYER_ID, v.id, 1.5, 1);
      this.world.signal('narrative:talked', { id: v.id, story: v.storyId });
    }
    return view;
  }

  /** Kairo's own reflection conversation (no NPC needed). */
  startReflection(actor: string = LOCAL_ACTOR): DialogueView | null {
    if (!this.authoritative()) return null;
    this.npcOfSession.set(actor, 'kairo');
    return this.dialogue.begin('kairo', actor);
  }

  choose(choiceId: string, actor: string = LOCAL_ACTOR, expectedRev?: number): DialogueView | null {
    const r = this.dialogue.choose(choiceId, actor, expectedRev);
    this.checkMilestones();
    if (!this.dialogue.isActive(actor)) this.npcOfSession.delete(actor);
    return r;
  }
  endConversation(actor: string = LOCAL_ACTOR): void { this.dialogue.end(actor); this.npcOfSession.delete(actor); }
  /** Call when a co-op player leaves so their conversation and companion ownership do not linger. */
  dropActor(actor: string): void {
    this.endConversation(actor);
    for (const [story, owner] of [...this.companionOwner]) if (owner === actor) this.setCompanion(story, false, actor);
  }
  timesTalked(story: string): number { return this.talked.get(story) ?? 0; }

  /**
   * Host-side entry point for co-op requests. Everything is re-validated here: the op, the actor's replicated
   * position, the conversation revision, quest state and companion ownership. Never trusts guest-supplied outcomes.
   */
  handleRemote(actor: string, req: { op: string; id: string; arg: string }, at: Vec3): RemoteResult {
    if (!this.authoritative()) return { ok: false, detail: 'only the host can run story actions' };
    if (!(REMOTE_OPS as readonly string[]).includes(req.op)) return { ok: false, detail: 'unknown story action' };
    const op = req.op as RemoteOp;
    const near = (id: string): boolean => {
      const v = this.world.civ.villagers.get(id);
      return !!v && Math.hypot(v.position.x - at.x, v.position.z - at.z) <= TALK_REACH;
    };
    switch (op) {
      case 'begin': {
        if (req.id === 'kairo') { const view = this.startReflection(actor); return view ? { ok: true, detail: 'reflecting', view } : { ok: false, detail: 'too many open conversations' }; }
        if (!this.canConverse(req.id)) return { ok: false, detail: 'they have nothing more to say right now' };
        if (!near(req.id)) return { ok: false, detail: 'too far away to talk' };
        const view = this.startConversation(req.id, actor);
        return view ? { ok: true, detail: 'conversation started', view } : { ok: false, detail: 'too many open conversations' };
      }
      case 'choose': {
        const npc = this.npcOfSession.get(actor);
        if (!npc || npc !== req.id || !this.dialogue.isActive(actor)) return { ok: false, detail: 'no such conversation' };
        if (npc !== 'kairo' && !near(npc)) { this.endConversation(actor); return { ok: false, detail: 'walked away from the conversation' }; }
        const m = /^(\d{1,6}):([a-z0-9_]{1,40})$/.exec(req.arg);
        if (!m) return { ok: false, detail: 'malformed choice' };
        const rev = Number(m[1]);
        if (rev !== this.dialogue.sessionRev(actor)) return { ok: false, detail: 'stale conversation step', view: this.dialogue.view(actor) };
        const before = this.dialogue.view(actor);
        if (!before?.choices.some((c) => c.id === m[2] && c.available)) return { ok: false, detail: 'that choice is not available', view: before };
        return { ok: true, detail: 'choice recorded', view: this.choose(m[2] as string, actor, rev) };
      }
      case 'end': this.endConversation(actor); return { ok: true, detail: 'conversation ended', view: null };
      case 'quest-accept': {
        const q = this.world.quests.get(req.id);
        if (!q || q.status !== 'available') return { ok: false, detail: 'that mission is not available' };
        return this.world.acceptQuest(req.id) ? { ok: true, detail: 'mission accepted' } : { ok: false, detail: 'could not accept mission' };
      }
      case 'quest-choose': {
        const q = this.world.quests.get(req.id);
        if (!q?.awaitingChoice) return { ok: false, detail: 'that mission is not waiting for a decision' };
        const r = this.world.chooseQuest(req.id, req.arg);
        return r.ok ? { ok: true, detail: 'decision recorded' } : { ok: false, detail: 'that decision is not available' };
      }
      case 'companion-off': {
        if (!PROFILE_BY_STORY.has(req.id) || this.companionOwner.get(req.id) !== actor) return { ok: false, detail: 'they are not travelling with you' };
        this.setCompanion(req.id, false, actor);
        return { ok: true, detail: 'they head back to camp' };
      }
    }
  }

  // ---- companions ---------------------------------------------------------------
  isCompanion(story: string): boolean { return this.world.story.hasFlag(COMPANION_FLAG(story)); }
  /** Active companions that still exist in the settlement. */
  companions(): string[] {
    const present = new Set(this.world.civ.villagers.list().map((v) => v.storyId));
    return PROFILES.map((p) => p.story).filter((s) => this.isCompanion(s) && present.has(s));
  }
  companionOwnerOf(story: string): string | null { return this.companionOwner.get(story) ?? null; }
  setCompanion(story: string, on: boolean, actor: string = LOCAL_ACTOR): boolean {
    if (!this.authoritative()) return false; // guests ask the host; they never flip companion state themselves
    const profile = PROFILE_BY_STORY.get(story);
    const v = this.world.civ.villagers.list().find((x) => x.storyId === story);
    if (!profile || !v) return false;
    if (on) {
      if (this.isCompanion(story)) return this.companionOwner.get(story) === actor;
      if (this.companions().length >= MAX_COMPANIONS) return false;
      if (this.world.view.bond(story) < profile.companionBond) return false;
      this.companionOwner.set(story, actor);
    } else {
      if (!this.isCompanion(story)) return true;
      const owner = this.companionOwner.get(story);
      if (owner && owner !== actor && actor !== LOCAL_ACTOR) return false; // only the recruiter (or the host) can dismiss
      this.companionOwner.delete(story); this.follow.delete(story);
    }
    this.world.story.setFlag(COMPANION_FLAG(story), on);
    this.world.signal('narrative:companionChanged', { story, on });
    return true;
  }

  private targetFor(story: string): Vec3 | null {
    const owner = this.companionOwner.get(story) ?? LOCAL_ACTOR;
    return this.hooks.actorPosition?.(owner) ?? (owner === LOCAL_ACTOR ? this.hooks.player() : null) ?? this.hooks.player();
  }

  // ---- routines & companion behaviour ------------------------------------------------
  private inBlock(h: number, from: number, to: number): boolean { return from <= to ? h >= from && h < to : h >= from || h < to; }

  /** Where a character wants to be right now, or null for normal behaviour. Companions follow their recruiter first. */
  private directive(v: { id: string; storyId?: string | undefined; position: Vec3 }): { target: Vec3; reach: number; ignoreSleep?: boolean } | null {
    const s = v.storyId;
    const h = this.hooks.hour();
    if (s && this.isCompanion(s)) {
      const p = this.targetFor(s);
      if (p) {
        const idx = Math.max(0, this.companions().indexOf(s));
        let angle = Math.PI * (0.75 + 0.5 * idx);
        // Idle sway: every few seconds companions drift to a new spot beside the player instead of standing frozen.
        angle += (Math.floor(this.clockT / 7) % 5) * 0.55 * (idx === 0 ? 1 : -1);
        let dist = 3;
        if (this.threat) { // guard stance: put yourself between the player and the danger
          angle = Math.atan2(this.threat.z - p.z, this.threat.x - p.x) + (idx === 0 ? 0.35 : -0.35);
          dist = 2.4;
        }
        return { target: { x: p.x + Math.cos(angle) * dist, y: p.y, z: p.z + Math.sin(angle) * dist }, reach: 3.2, ignoreSleep: true };
      }
    }
    // Daily routine: short blocks around the camp; everything between blocks is the normal work AI.
    if (s) {
      const profile = PROFILE_BY_STORY.get(s);
      const block = profile?.schedule.find((b) => this.inBlock(h, b.from, b.to));
      if (profile && block) {
        const base = this.world.place(block.place);
        const slot = PROFILES.findIndex((x) => x.story === s);
        return { target: { x: base.x + (slot - 1.5) * 1.6, y: base.y, z: base.z + (slot % 2 === 0 ? 1.2 : -1.2) }, reach: 1.8 };
      }
      return null;
    }
    // Everyone else joins the evening gathering for about an hour and a half, spread out deterministically.
    if (this.inBlock(h, 19, 20.5) && this.attendsGathering(v.id)) {
      const base = this.world.place('hearth');
      const k = hash(v.id);
      return { target: { x: base.x + ((k % 7) - 3) * 1.4, y: base.y, z: base.z + (((k >> 3) % 7) - 3) * 1.4 }, reach: 2.2 };
    }
    return null;
  }
  private attendsGathering(id: string): boolean { return hash(id) % 5 !== 0 && this.world.civ.day % 7 !== 6; } // one rest day a week

  /** What a character is doing at an hour (for UI and dialogue flavour). */
  activityNote(story: string, hour = this.hooks.hour()): string | null {
    if (this.isCompanion(story)) return this.threat ? 'standing guard' : 'travelling with you';
    return PROFILE_BY_STORY.get(story)?.schedule.find((x) => this.inBlock(hour, x.from, x.to))?.note ?? null;
  }

  /** Per-frame upkeep: companion catch-up when stuck or far behind, danger awareness, first aid and idle chatter. */
  update(dt: number): void {
    if (!(dt > 0) || !this.authoritative()) return;
    this.clockT += dt;
    for (const [k, v] of this.cooldowns) { const n = v - dt; if (n <= 0) this.cooldowns.delete(k); else this.cooldowns.set(k, n); }
    this.reactT += dt;
    if (this.reactT < REACT_PERIOD) return;
    const step = this.reactT; this.reactT = 0;
    this.discoverForGuests();
    const comps = this.companions();
    if (!comps.length) { this.threat = null; this.follow.clear(); return; }
    for (const story of comps) this.keepUp(story, step);
    this.scanThreat(comps);
    this.react(comps);
  }

  /** Sites are discovered by proximity of any session player, not just the host. */
  private discoverForGuests(): void {
    for (const a of this.hooks.remoteActors?.() ?? []) {
      const id = this.world.story.siteNear(a.position.x, a.position.z);
      if (id) this.world.story.discoverSite(id);
    }
  }

  private keepUp(story: string, dt: number): void {
    const v = this.world.civ.villagers.list().find((x) => x.storyId === story);
    const p = this.targetFor(story);
    if (!v || !p) return;
    const f = this.follow.get(story) ?? { lastX: v.position.x, lastZ: v.position.z, stuck: 0 };
    const dist = Math.hypot(v.position.x - p.x, v.position.z - p.z);
    const moved = Math.hypot(v.position.x - f.lastX, v.position.z - f.lastZ);
    f.stuck = dist > 6 && moved < 0.3 * dt ? f.stuck + dt : 0; // far away and not progressing: blocked by terrain
    f.lastX = v.position.x; f.lastZ = v.position.z;
    if (dist > CATCH_UP_DISTANCE || f.stuck >= STUCK_SECONDS) {
      v.position = this.world.walkableNear({ x: p.x - 3, y: p.y, z: p.z - 3 });
      v.activity = null; v.blockedTime = 0; f.stuck = 0; f.lastX = v.position.x; f.lastZ = v.position.z;
    }
    this.follow.set(story, f);
  }

  private scanThreat(comps: string[]): void {
    const p = this.targetFor(comps[0] as string);
    let best: Vec3 | null = null, bestD = 28;
    if (p) {
      for (const a of this.world.wildlife.list()) {
        if (a.domesticated || SPECIES_BY_ID.get(a.species)?.diet !== 'carnivore') continue;
        const d = Math.hypot(a.position.x - p.x, a.position.z - p.z);
        if (d < bestD) { bestD = d; best = a.position; }
      }
    }
    const was = this.threat !== null;
    this.threat = best ? { x: best.x, y: best.y, z: best.z } : null;
    if (this.threat && !was) this.bark(comps.find((s) => PROFILE_BY_STORY.get(s)?.role === 'scout') ?? comps[0] as string, 'danger', 'danger');
  }

  private react(comps: string[]): void {
    const vit = this.hooks.vitals?.();
    for (const story of comps) {
      const profile = PROFILE_BY_STORY.get(story);
      if (!profile || (this.companionOwner.get(story) ?? LOCAL_ACTOR) !== LOCAL_ACTOR || !vit) continue; // first aid only for the host's own character
      const healKey = `heal:${story}`, feedKey = `feed:${story}`;
      if (vit.health < 45 && !this.cooldowns.has(healKey)) {
        const healer = profile.role === 'healer';
        if (!healer || this.world.view.stock('herbs') >= 1) {
          if (healer) this.world.applyEffect({ t: 'consume', item: 'herbs', qty: 1 }, 'companion:first-aid');
          this.hooks.applyVitals?.({ health: healer ? 18 : 8 });
          this.cooldowns.set(healKey, COOLDOWN.heal);
          this.bark(story, 'heal', `heal:${story}`);
          continue;
        }
      }
      if ((vit.hunger < 20 || vit.thirst < 20) && !this.cooldowns.has(feedKey) && this.world.view.stock('food') >= 1) {
        this.world.applyEffect({ t: 'consume', item: 'food', qty: 1 }, 'companion:share-food');
        this.hooks.applyVitals?.({ hunger: 25 });
        this.cooldowns.set(feedKey, COOLDOWN.feed);
        this.bark(story, 'hungry', `hungry:${story}`);
        continue;
      }
    }
    // Occasional unprompted line; never during danger or while a conversation is open.
    if (!this.threat && !this.dialogue.isActive() && !this.cooldowns.has('idle')) {
      const story = comps[this.barkIndex++ % comps.length] as string;
      const h = this.hooks.hour();
      this.cooldowns.set('idle', COOLDOWN.idle);
      this.bark(story, h >= 21 || h < 5 ? 'night' : 'idle', null);
    }
  }

  private bark(story: string, kind: 'idle' | 'night' | 'danger' | 'heal' | 'hungry', cooldownKey: string | null): void {
    const profile = PROFILE_BY_STORY.get(story);
    if (!profile) return;
    if (cooldownKey === 'danger') { if (this.cooldowns.has('danger')) return; this.cooldowns.set('danger', COOLDOWN.danger); }
    const lines = profile.barks[kind];
    this.hooks.announce?.('npc', profile.name, lines[this.barkIndex++ % lines.length] as string);
  }

  // ---- discovery ---------------------------------------------------------------------
  /** Pays the one-time site reward and gives the player clear feedback. Idempotent per site, host/solo only. */
  onSiteDiscovered(id: string): string | null {
    if (!this.authoritative() || this.siteRewards.has(id)) return null;
    this.siteRewards.add(id);
    const site = this.world.siteViews().find((s) => s.id === id);
    const reward = SITE_REWARDS[id] ?? GENERIC_SITE_REWARD;
    for (const e of reward.effects) this.apply(e, `site:${id}`);
    const name = site?.name ?? id;
    this.hooks.announce?.('discovery', `Discovered: ${name}`, `${reward.text} ${describeEffects(reward.effects)}`.trim());
    this.checkMilestones();
    return name;
  }
  siteRewarded(id: string): boolean { return this.siteRewards.has(id); }

  // ---- milestones & encounters --------------------------------------------------------
  /** Marks relationship milestones as story flags (`bond_<story>_<level>`), once each. */
  checkMilestones(): void {
    if (!this.authoritative()) return;
    for (const p of PROFILES) {
      const trust = this.world.view.bond(p.story);
      for (const { level, trust: t } of BOND_LEVELS) {
        const key = `${p.story}:${level}`;
        if (trust >= t && !this.milestones.has(key)) {
          this.milestones.add(key);
          this.world.story.setFlag(`bond_${p.story}_${level}`, true);
          this.world.story.record('relationship', `${p.name} and the settlement’s trust deepen: ${level}.`);
          this.world.signal('narrative:milestone', { story: p.story, level });
          this.hooks.announce?.('npc', p.name, level === 'acquaintance' ? `${p.name} seems more at ease around you.` : level === 'confidant' ? `${p.name} trusts you with things they do not tell others.` : `${p.name} would follow you anywhere in Auren.`);
        }
      }
    }
  }

  /** Call once per game day (or often; it is idempotent per day). Fires any encounter whose conditions now hold. */
  dailyTick(): string[] {
    if (!this.authoritative()) return [];
    const day = this.world.civ.day;
    if (day === this.lastDay) return [];
    this.lastDay = day;
    this.repairCompanions();
    this.checkMilestones();
    const fired: string[] = [];
    const env = { query: this.world.view, hour: () => this.hooks.hour(), isCompanion: (s: string) => this.isCompanion(s), quest: (id: string) => { const q = this.world.quests.get(id); return q ? { status: q.status, stageId: q.stageId, awaitingChoice: q.awaitingChoice } : null; } };
    for (const enc of this.encounters) {
      if (this.encountersDone.has(enc.id) || !evalNarrative(enc.when, env)) continue;
      this.encountersDone.add(enc.id);
      for (const e of enc.effects) this.apply(e, `encounter:${enc.id}`);
      this.world.signal('narrative:encounter', { id: enc.id });
      this.hooks.announce?.(enc.kind ?? 'event', enc.title, enc.text);
      fired.push(enc.id);
    }
    return fired;
  }
  encounterDone(id: string): boolean { return this.encountersDone.has(id); }

  /** Clears companion flags that point at someone who is gone, or exceed the limit. Safe to call any time. */
  repairCompanions(): string[] {
    const fixed: string[] = [];
    const present = new Set(this.world.civ.villagers.list().map((v) => v.storyId));
    let kept = 0;
    for (const p of PROFILES) {
      if (!this.isCompanion(p.story)) { this.companionOwner.delete(p.story); continue; }
      if (!present.has(p.story) || kept >= MAX_COMPANIONS) { this.world.story.setFlag(COMPANION_FLAG(p.story), false); this.companionOwner.delete(p.story); this.follow.delete(p.story); fixed.push(p.story); } else kept++;
    }
    return fixed;
  }

  // ---- persistence -------------------------------------------------------------------------
  serialize(): NarrativeSave {
    return {
      version: NARRATIVE_SAVE_VERSION, ...this.dialogue.serialize(), talked: Object.fromEntries(this.talked), lastTalkDay: Object.fromEntries(this.lastTalkDay),
      encounters: [...this.encountersDone].sort(), milestones: [...this.milestones].sort(), companionOwner: Object.fromEntries(this.companionOwner), siteRewards: [...this.siteRewards].sort(),
    };
  }
  /** Strict loader. Throws on structurally invalid data; use `restore` for crash-proof loading. */
  deserialize(s: NarrativeSave): void {
    if (!isRec(s) || (s.version !== 1 && s.version !== 2)) throw new Error(`Unsupported narrative save version ${String((s as { version?: unknown } | null)?.version)}`);
    this.dialogue.deserialize({ seen: strList(s.seen), picked: strList(s.picked) });
    this.talked = new Map(numMap(s.talked)); this.lastTalkDay = new Map(numMap(s.lastTalkDay));
    this.encountersDone = new Set(strList(s.encounters).filter((x) => this.encounters.some((e) => e.id === x)));
    this.milestones = new Set(strList(s.milestones));
    this.siteRewards = new Set(strList(s.siteRewards));
    this.companionOwner = new Map(strMap(s.companionOwner).filter(([k]) => PROFILE_BY_STORY.has(k)));
    this.follow.clear(); this.cooldowns.clear(); this.npcOfSession.clear(); this.threat = null; this.lastDay = -1;
    this.repairCompanions();
  }
  /** Never throws: corrupt or unknown data resets the narrative layer to a clean state and reports why. */
  restore(data: unknown): { ok: boolean; reason?: string } {
    try { this.deserialize(data as NarrativeSave); return { ok: true }; }
    catch (err) { this.reset(); return { ok: false, reason: String(err instanceof Error ? err.message : err) }; }
  }
  reset(): void {
    this.dialogue.reset(); this.talked.clear(); this.lastTalkDay.clear(); this.encountersDone.clear(); this.milestones.clear(); this.siteRewards.clear();
    this.companionOwner.clear(); this.follow.clear(); this.cooldowns.clear(); this.npcOfSession.clear(); this.threat = null; this.lastDay = -1;
  }
}

function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function describeEffects(effects: NarrativeEffect[]): string {
  const parts: string[] = [];
  for (const e of effects) {
    if (e.t === 'item') parts.push(`+${e.qty} ${e.item.replace(/_/g, ' ')}`);
    else if (e.t === 'trust') parts.push('settlement trust grows');
    else if (e.t === 'lore') parts.push('new codex entry');
  }
  return parts.length ? `(${parts.join(', ')})` : '';
}
