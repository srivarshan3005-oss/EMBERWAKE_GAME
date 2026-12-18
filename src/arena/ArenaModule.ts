import * as THREE from 'three';
import { WORLD_HALF } from '@/config/constants';
import { BattleWorldToken } from '@/battleworld/BattleWorldModule';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { PlayerAvatarToken } from '@/player/PlayerModule';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { ARENA_CSS } from './arenaStyles';
import { ArenaLobbyScreen } from './ArenaLobbyScreen';
import { ArenaStore, STONE_TUNING, StoneRevive, cardinalFor, gridCell, headingDegrees, hudCssVars, matchReward } from './arenaData';

interface Saved { mat: THREE.MeshStandardMaterial; color: THREE.Color; rough: number; metal: number; emissive: THREE.Color; ei: number }

const STONE_COLOR = new THREE.Color(0x8d8f8a);
const THAW_GLOW = new THREE.Color(0x46d1c0);

/**
 * Arena presentation layer: Free-Fire-style lobby and match HUD, touch HUD layout, hero perks, map selection,
 * match rewards and the stone-to-human mechanic (a lethal blow in a match turns you to stone; a Thaw Tonic turns you back).
 */
export class ArenaModule implements GameModule {
  readonly id = 'arena';
  readonly dependsOn = ['flow', 'gameplay', 'player', 'ui', 'input', 'world', 'game', 'battleworld', 'character'] as const;

  private ctx!: GameContext;
  private store!: ArenaStore;
  private readonly stone = new StoneRevive();
  private readonly offs: Array<() => void> = [];
  private readonly saved: Saved[] = [];
  private style!: HTMLStyleElement;
  private hud!: HTMLElement;
  private grade!: HTMLElement;
  private stoneFx!: HTMLElement;
  private compass!: HTMLCanvasElement;
  private zoneEl!: HTMLElement;
  private aliveEl!: HTMLElement;
  private killsEl!: HTMLElement;
  private feed!: HTMLElement;
  private hpBar!: HTMLElement;
  private epBar!: HTMLElement;
  private cellEl!: HTMLElement;
  private reviveBox!: HTMLElement;
  private reviveMsg!: HTMLElement;
  private reviveBtn!: HTMLButtonElement;
  private giveBtn!: HTMLButtonElement;
  private lobby!: ArenaLobbyScreen;
  private perkApplied = false;
  private granted: Array<[string, number]> = [];
  private allowDeath = false;
  private hudTimer = 0;
  private prevHealMul = 1;
  private t = 0;
  /** Battle World rivals mirrored into the match service so counters, placement, victory and rewards work. */
  private rivalsBridged = false;
  private rivalKills = 0;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const { services, events } = ctx;
    this.store = new ArenaStore(ArenaModule.safeStorage());
    this.style = document.createElement('style');
    this.style.dataset.emberwakeArena = 'true';
    this.style.textContent = ARENA_CSS;
    document.head.appendChild(this.style);
    const root = services.get(Tokens.Ui).root;
    this.applyHud();

    const flow = services.get(Tokens.Flow);
    this.lobby = new ArenaLobbyScreen({
      root, store: this.store, profile: services.get(Tokens.Profile), events,
      applyHud: () => this.applyHud(),
      startMatch: () => void flow.startMatch({ teamSize: this.store.state.teamSize, seed: this.store.map.seed }),
    });
    this.lobby.flowRef = flow;
    this.offs.push(flow.registerScreen('lobby', this.lobby));
    this.buildHud(root);
    // Arena lobby is the first screen; Survival remains one tap away.
    if (flow.state === 'mainMenu') flow.openLobby();

    services.get(Tokens.Input).bind('stoneRevive', ['Digit5']);
    services.get(GameplayApiToken).vitals.setDeathGuard((cause) => this.guardDeath(cause));

    this.offs.push(
      events.on('match:opened', () => this.onMatchOpen()),
      events.on('match:closed', () => this.onMatchClose()),
      events.on('match:participantEliminated', (e) => this.onEliminated(e.id, e.by)),
      events.on('match:finished', ({ result }) => {
        const r = matchReward(result.placement, result.totalTeams, result.kills, result.outcome === 'victory');
        this.store.award(r.gold, r.gems);
        events.emit('ui:toast', { message: `Match reward: +${r.gold} gold${r.gems ? `, +${r.gems} gems` : ''}`, kind: 'success' });
      }),
    );
  }

  dispose(): void {
    this.ctx.services.tryGet(GameplayApiToken)?.vitals.setDeathGuard(null);
    this.restoreMaterials();
    for (const off of this.offs) off();
    this.hud.remove();
    this.lobby.hide();
    this.style.remove();
  }

  private static safeStorage(): Storage | null {
    try { return window.localStorage; } catch { return null; }
  }

  // ───────────── HUD layout ─────────────

  private applyHud(): void {
    const root = this.ctx.services.get(Tokens.Ui).root;
    for (const [k, v] of Object.entries(hudCssVars(this.store.hudLayout))) root.style.setProperty(k, v);
  }

  private buildHud(root: HTMLElement): void {
    const h = (cls: string, html = '', parent: HTMLElement = this.hud): HTMLElement => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; parent.appendChild(e); return e; };
    this.hud = document.createElement('div');
    this.hud.className = 'ar-hud';
    root.appendChild(this.hud);
    this.grade = h('ar-grade');
    this.stoneFx = h('ar-stonefx');
    const comp = h('ar-compass');
    this.compass = document.createElement('canvas');
    this.compass.width = 680; this.compass.height = 52;
    comp.appendChild(this.compass);
    this.zoneEl = h('ar-zone', '');
    const stats = h('ar-stats');
    this.aliveEl = h('ar-stat alive', '', stats);
    this.killsEl = h('ar-stat kills', '', stats);
    this.cellEl = h('ar-stat', '', stats);
    this.feed = h('ar-feed');
    const vit = h('ar-vitals', '<div>EP</div>');
    this.epBar = h('ar-bar ep', '<i></i><em></em>', vit);
    vit.insertAdjacentHTML('beforeend', '<div style="margin-top:4px">HP</div>');
    this.hpBar = h('ar-bar hp', '<i></i><em></em>', vit);
    this.reviveBox = h('ar-revive');
    this.reviveMsg = h('msg', '', this.reviveBox);
    const row = h('row', '', this.reviveBox);
    this.reviveBtn = document.createElement('button');
    this.reviveBtn.type = 'button';
    this.reviveBtn.innerHTML = `REVIVE ME`;
    this.reviveBtn.addEventListener('click', () => this.tryRevive());
    row.appendChild(this.reviveBtn);
    this.giveBtn = document.createElement('button');
    this.giveBtn.type = 'button'; this.giveBtn.className = 'alt'; this.giveBtn.textContent = 'GIVE UP';
    this.giveBtn.addEventListener('click', () => { if (this.stone.phase === 'stone') this.expire(); });
    row.appendChild(this.giveBtn);
  }

  // ───────────── match lifecycle ─────────────

  private inMatch(): boolean {
    const f = this.ctx.services.get(Tokens.Flow);
    return f.session?.mode === 'battleRoyale';
  }

  private onMatchOpen(): void {
    const { services } = this.ctx;
    const hero = this.store.hero;
    const gp = services.get(GameplayApiToken);
    const player = services.get(Tokens.Player);
    this.perkApplied = true;
    if (hero.perk.speed) player.setSpeedModifier('arena-hero', hero.perk.speed);
    this.prevHealMul = gp.vitals.healingMultiplier;
    if (hero.perk.healing) gp.vitals.healingMultiplier = this.prevHealMul * hero.perk.healing;
    this.granted = [];
    const items: Record<string, number> = { [STONE_TUNING.reviveItem]: 1, ...(hero.perk.items ?? {}) };
    if (hero.perk.items?.[STONE_TUNING.reviveItem]) items[STONE_TUNING.reviveItem] = 1 + (hero.perk.items[STONE_TUNING.reviveItem] as number);
    for (const [id, n] of Object.entries(items)) {
      if (!gp.items.has(id)) continue;
      const left = gp.inventory.add(id, n);
      if (n - left > 0) this.granted.push([id, n - left]);
    }
    this.applyHud();
    this.feed.replaceChildren();
    this.grade.style.background = this.store.map.grade;
  }

  private onMatchClose(): void {
    const { services } = this.ctx;
    if (this.rivalsBridged) { services.tryGet(BattleWorldToken)?.leaveMatch(); this.rivalsBridged = false; this.rivalKills = 0; }
    if (this.perkApplied) {
      services.get(Tokens.Player).setSpeedModifier('arena-hero', 1);
      const gp = services.get(GameplayApiToken);
      gp.vitals.healingMultiplier = this.prevHealMul;
      for (const [id, n] of this.granted) { const take = Math.min(n, gp.inventory.count(id)); if (take > 0) gp.inventory.remove(id, take); }
      this.granted = [];
      this.perkApplied = false;
    }
    this.clearStone();
    this.hud.style.display = 'none';
  }

  /**
   * The lobby's START MATCH opens a match with only the local player registered. Opponents live in the Battle World
   * contender simulation, so start it on the shared ground map and mirror its rivals as `bot` participants: the match
   * service then reports real alive counts and placement, ends in victory/defeat, and pays rewards.
   */
  private syncRivals(): void {
    const { services } = this.ctx;
    const match = services.get(Tokens.Match);
    const bw = services.tryGet(BattleWorldToken);
    if (!bw) return;
    if (!this.rivalsBridged) {
      if (match.phase !== 'preparation' || services.get(Tokens.Game).phase !== 'playing' || bw.matchActive) return;
      if (!bw.startMatch('ground')) return;
      for (const c of bw.contenders) match.registerParticipant({ id: `rival-${c.id}`, name: c.name, kind: 'bot' });
      this.rivalsBridged = true;
      this.rivalKills = (bw as unknown as { kills: number }).kills ?? 0;
      return;
    }
    const kills = (bw as unknown as { kills: number }).kills ?? 0;
    let credit = kills > this.rivalKills ? match.localId : null;
    this.rivalKills = kills;
    for (const c of bw.contenders) {
      if (c.state !== 'dead') continue;
      const id = `rival-${c.id}`;
      if (match.getParticipant(id)?.alive && match.eliminate(id, credit, 'eliminated')) credit = null;
    }
  }

  private onEliminated(id: string, by: string | null): void {
    const m = this.ctx.services.get(Tokens.Match);
    const name = (pid: string | null): string => (pid ? m.getParticipant(pid)?.name ?? pid : 'The zone');
    const row = document.createElement('div');
    row.textContent = `${name(by)} eliminated ${name(id)}`;
    this.feed.appendChild(row);
    setTimeout(() => row.remove(), 5000);
    while (this.feed.childElementCount > 4) this.feed.firstElementChild?.remove();
  }

  // ───────────── stone to human ─────────────

  private guardDeath(_cause: string): boolean {
    if (this.allowDeath) return false;
    if (this.stone.active) return true;
    if (!this.inMatch() || this.ctx.services.get(Tokens.Match).phase !== 'active') return false;
    this.petrify();
    return true;
  }

  private petrify(): void {
    const { services, events } = this.ctx;
    const secs = STONE_TUNING.baseSeconds + (this.store.hero.perk.stoneSeconds ?? 0);
    if (!this.stone.petrify(secs)) return;
    services.get(Tokens.Player).lockControls('stone');
    this.snapshotMaterials();
    this.reviveBox.style.display = 'flex';
    events.emit('ui:toast', { message: 'You turned to stone! Use a Thaw Tonic to become human again.', kind: 'warning' });
  }

  private tryRevive(): void {
    const gp = this.ctx.services.get(GameplayApiToken);
    if (this.stone.phase !== 'stone') return;
    if (!gp.inventory.has(STONE_TUNING.reviveItem)) {
      this.ctx.events.emit('ui:toast', { message: 'You have no Thaw Tonic.', kind: 'warning' });
      return;
    }
    gp.inventory.remove(STONE_TUNING.reviveItem, 1);
    this.stone.beginThaw(this.store.hero.perk.thawFaster ?? 0);
  }

  /** Stone timer ran out (or the player gave up): eliminate the player. */
  private expire(): void {
    this.stone.reset();
    this.clearStone();
    this.allowDeath = true;
    this.ctx.services.get(GameplayApiToken).vitals.damage(9999, 'petrified');
    this.allowDeath = false;
  }

  private clearStone(): void {
    this.stone.reset();
    this.restoreMaterials();
    this.reviveBox.style.display = 'none';
    this.stoneFx.style.opacity = '0';
    this.ctx.services.get(Tokens.Player).unlockControls('stone');
  }

  private snapshotMaterials(): void {
    this.saved.length = 0;
    const seen = new Set<THREE.Material>();
    this.ctx.services.get(PlayerAvatarToken).group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const s = m as THREE.MeshStandardMaterial;
        if (!s.isMeshStandardMaterial || seen.has(s)) continue;
        seen.add(s);
        this.saved.push({ mat: s, color: s.color.clone(), rough: s.roughness, metal: s.metalness, emissive: s.emissive.clone(), ei: s.emissiveIntensity });
      }
    });
  }

  private restoreMaterials(): void {
    for (const s of this.saved) {
      s.mat.color.copy(s.color); s.mat.roughness = s.rough; s.mat.metalness = s.metal;
      s.mat.emissive.copy(s.emissive); s.mat.emissiveIntensity = s.ei;
    }
    this.saved.length = 0;
  }

  private paintStone(a: number, thawing: boolean): void {
    const glow = thawing ? (0.35 + 0.35 * Math.sin(this.t * 12)) * (1 - Math.abs(a - 0.5) * 1.2) : 0;
    for (const s of this.saved) {
      s.mat.color.copy(s.color).lerp(STONE_COLOR, a);
      s.mat.roughness = s.rough + (0.95 - s.rough) * a;
      s.mat.metalness = s.metal * (1 - a);
      s.mat.emissive.copy(s.emissive).lerp(THAW_GLOW, Math.max(0, glow));
      s.mat.emissiveIntensity = s.ei + Math.max(0, glow) * 1.2;
    }
    this.stoneFx.style.opacity = String(a * 0.85);
  }

  // ───────────── per-frame ─────────────

  update(frame: FrameInfo): void {
    const { services } = this.ctx;
    this.t += frame.realDt;
    const show = this.inMatch() && ['matchPreparation', 'matchActive', 'playerDead'].includes(services.get(Tokens.Flow).state);
    this.hud.style.display = show ? 'block' : 'none';
    if (!show) return;
    this.syncRivals();

    if (this.stone.active) {
      const r = this.stone.tick(frame.dt);
      this.paintStone(this.stone.stoneAmount, this.stone.phase === 'thawing');
      if (r === 'expired') this.expire();
      else if (r === 'revived') {
        this.clearStone();
        services.get(GameplayApiToken).vitals.heal(STONE_TUNING.reviveHealthPct);
        this.ctx.events.emit('ui:toast', { message: 'Stone to human: you are back on your feet!', kind: 'success' });
      }
      if (this.stone.phase === 'stone') {
        const has = services.get(GameplayApiToken).inventory.has(STONE_TUNING.reviveItem);
        this.reviveMsg.textContent = `TURNED TO STONE · ${Math.ceil(this.stone.remaining)}s`;
        this.reviveBtn.disabled = !has;
        this.giveBtn.disabled = false;
        this.reviveBtn.textContent = has ? 'REVIVE ME (THAW TONIC)' : 'NO THAW TONIC';
        if (services.get(Tokens.Input).wasPressed('stoneRevive')) this.tryRevive();
      } else if (this.stone.phase === 'thawing') {
        this.reviveMsg.textContent = 'THAWING…';
        this.reviveBtn.disabled = true;
        this.giveBtn.disabled = true;
      }
    }

    this.hudTimer -= frame.realDt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.1;
    this.drawCompass();
    this.refreshStats();
  }

  private refreshStats(): void {
    const { services } = this.ctx;
    const m = services.get(Tokens.Match);
    const me = m.getParticipant(m.localId);
    const p = services.get(Tokens.Player).position;
    this.aliveEl.textContent = `👥 ${m.aliveCount}`;
    this.killsEl.textContent = `☠ ${me?.kills ?? 0}`;
    this.cellEl.textContent = gridCell(p.x, p.z, WORLD_HALF);
    const v = services.get(GameplayApiToken).vitals.state;
    const hp = Math.max(0, Math.min(100, v.health));
    (this.hpBar.firstElementChild as HTMLElement).style.width = `${hp}%`;
    (this.epBar.firstElementChild as HTMLElement).style.width = `${v.stamina}%`;
    this.hpBar.classList.toggle('low', hp < 30);
    this.hpBar.lastElementChild!.textContent = `${Math.ceil(hp)}/100`;
    const z = services.tryGet(BattleWorldToken)?.zone;
    if (m.phase === 'preparation') { this.zoneEl.className = 'ar-zone'; this.zoneEl.innerHTML = `<i></i>Match starts in ${Math.ceil(m.preparationRemaining)}s`; }
    else if (z) {
      const mm = Math.floor(z.secondsLeft / 60);
      const ss = String(Math.floor(z.secondsLeft % 60)).padStart(2, '0');
      const closing = z.status !== 'waiting';
      this.zoneEl.className = `ar-zone${closing ? ' alert' : ''}`;
      this.zoneEl.innerHTML = `<i></i>${z.status === 'final' ? 'Final circle' : closing ? `Safe zone closing ${mm}:${ss}` : `Safe zone will shrink in ${mm}:${ss}`}`;
    } else this.zoneEl.innerHTML = '';
  }

  private drawCompass(): void {
    const c = this.compass.getContext('2d');
    if (!c) return;
    const W = this.compass.width, H = this.compass.height;
    c.clearRect(0, 0, W, H);
    const heading = headingDegrees(this.ctx.services.get(Tokens.Player).lookYaw);
    const span = 150;
    c.font = '700 22px system-ui'; c.textAlign = 'center'; c.fillStyle = '#fff'; c.strokeStyle = 'rgba(255,255,255,.6)';
    for (let d = Math.ceil((heading - span / 2) / 15) * 15; d <= heading + span / 2; d += 15) {
      const x = ((d - heading) / span + 0.5) * W;
      const deg = ((d % 360) + 360) % 360;
      if (deg % 45 === 0) c.fillText(cardinalFor(deg), x, 32);
      else { c.beginPath(); c.moveTo(x, 18); c.lineTo(x, 34); c.stroke(); }
    }
    c.fillStyle = '#ffc83a';
    c.beginPath(); c.moveTo(W / 2 - 8, 0); c.lineTo(W / 2 + 8, 0); c.lineTo(W / 2, 12); c.fill();
    c.fillStyle = '#fff'; c.font = '700 16px system-ui';
    c.fillText(String(Math.round(heading)), W / 2, 50);
  }
}
