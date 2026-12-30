import { QUALITY_PROFILES } from '@/config/qualityProfiles';
import { runtimeSettings } from '@/config/runtimeSettings';
import type { EventBus } from '@/core/EventBus';
import type { IAudioService, ISettingsService, SettingsPatch } from '@/shared/contracts/engine';
import type { FlowScreen, FlowScreenInfo, FlowState } from '@/shared/contracts/flow';
import type { IMatchService, MatchResult } from '@/shared/contracts/match';
import type { ISaveService } from '@/shared/contracts/save';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';
import { CHARACTERS } from '@/shared/lore';
import type { CharacterId } from '@/shared/types';
import { getRenderPrefs, setRenderPrefs, type PremiumPreset } from '../renderPrefs';
import type { TargetHeight } from '../renderTarget';
import { OUTFIT_CHOICES, SAVE_SLOTS, type ProfileStore } from '../ProfileStore';
import type { FlowController } from './FlowController';

export interface FlowUiDeps {
  root: HTMLElement;
  flow: FlowController;
  profile: ProfileStore;
  settings: ISettingsService;
  save: ISaveService;
  match: IMatchService;
  events: EventBus<GameEvents>;
  isTouch: boolean;
  /** Quality the renderer was created with (shadow capability is fixed at boot). */
  bootShadows: boolean;
  parseSeed(text: string): number;
  getAudio(): IAudioService | undefined;
}

const DEATH_CAUSES: Readonly<Record<string, string>> = {
  dehydration: 'Dehydration',
  starvation: 'Starvation',
  hypothermia: 'Hypothermia',
  heatstroke: 'Heatstroke',
  sickness: 'Sickness',
  injury: 'Injury',
  abandoned: 'Abandoned the match',
};

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

type BuiltIn = 'menu' | 'lobby' | 'character' | 'loading' | 'pause' | 'death' | 'outcome' | 'results';

const STATE_TO_BUILTIN: Partial<Record<FlowState, BuiltIn>> = {
  mainMenu: 'menu',
  lobby: 'lobby',
  characterSelect: 'character',
  worldLoading: 'loading',
  paused: 'pause',
  playerDead: 'death',
  victory: 'outcome',
  defeat: 'outcome',
  results: 'results',
};

const FLOW_CSS = `
.ew-flow-bar{height:8px;width:min(420px,80vw);background:rgba(255,255,255,.12);border-radius:6px;overflow:hidden}
.ew-flow-bar>i{display:block;height:100%;width:0;background:linear-gradient(90deg,#3fb3c8,#9be7f2);transition:width .15s}
.ew-flow-stats{display:grid;grid-template-columns:auto auto;gap:6px 24px;text-align:left;font-size:14px;margin:6px 0}
.ew-flow-stats b{color:#9be7f2;font-weight:700;text-align:right}
.ew-flow-status{position:absolute;top:10px;left:12px;padding:6px 12px;font:700 13px system-ui;letter-spacing:.08em;display:none}
.ew-flow-pick{min-width:260px;text-align:left}
.ew-flow-pick[aria-pressed=true]{border-color:#9be7f2;background:rgba(25,100,119,.72)}
.ew-flow-pick small{display:block;opacity:.7;font-weight:500;font-size:12px}
`;

/** Every flow screen. Screens are thin: all rules live in FlowController / FlowMachine. */
export class FlowUi {
  private readonly style = document.createElement('style');
  private readonly screens = {} as Record<BuiltIn, HTMLElement>;
  private readonly settingsScreen: HTMLElement;
  private readonly infoScreen: HTMLElement;
  private readonly statusStrip: HTMLElement;
  private overlay: 'settings' | 'info' | null = null;
  private shownCustom: FlowScreen[] = [];
  private continueBtn!: HTMLButtonElement;
  private slotStatus!: HTMLElement;
  private seedInput!: HTMLInputElement;
  private importInput!: HTMLInputElement;
  private slotSelect!: HTMLSelectElement;
  private loadingLabel!: HTMLElement;
  private loadingBar!: HTMLElement;
  private teamSize = 1;
  private statusTimer = 0;
  private readonly offs: Array<() => void> = [];

  constructor(private readonly d: FlowUiDeps) {
    this.style.dataset.emberwakeFlow = 'true';
    this.style.textContent = FLOW_CSS;
    document.head.appendChild(this.style);
    this.screens.menu = this.buildMenu();
    this.screens.lobby = this.shell('ew-screen ew-flow-lobby', 'rgba(5,9,11,.78)');
    this.screens.character = this.shell('ew-screen', 'rgba(5,9,11,.86)');
    this.screens.loading = this.buildLoading();
    this.screens.pause = this.shell('ew-screen', 'rgba(8,10,16,.6)');
    this.screens.death = this.shell('ew-screen', 'rgba(40,6,6,.72)');
    this.screens.outcome = this.shell('ew-screen', 'rgba(5,9,11,.7)');
    this.screens.results = this.shell('ew-screen', 'rgba(5,9,11,.9)');
    this.settingsScreen = this.shell('ew-screen ew-settings-screen', 'rgba(5,8,10,.94)', 50);
    this.infoScreen = this.shell('ew-screen ew-info-screen', 'rgba(5,8,10,.96)', 55);
    this.statusStrip = document.createElement('div');
    this.statusStrip.className = 'ew-panel ew-flow-status';
    d.root.append(...Object.values(this.screens), this.settingsScreen, this.infoScreen, this.statusStrip);

    this.offs.push(
      d.events.on('flow:stateChanged', () => this.render()),
      d.events.on('flow:loadProgress', ({ label, progress }) => {
        this.loadingLabel.textContent = label.toUpperCase();
        this.loadingBar.style.width = `${Math.round(progress * 100)}%`;
      }),
      d.events.on('save:completed', () => void this.refreshContinueButton()),
    );
    this.render();
  }

  // ───────────── public ─────────────

  render(): void {
    const state = this.d.flow.state;
    for (const screen of this.shownCustom) screen.hide();
    this.shownCustom = [];
    for (const el of Object.values(this.screens)) el.style.display = 'none';
    this.settingsScreen.style.display = this.overlay === 'settings' ? 'flex' : 'none';
    this.infoScreen.style.display = this.overlay === 'info' ? 'flex' : 'none';
    this.statusStrip.style.display = 'none';
    if (this.overlay) return;
    const custom = this.d.flow.screensFor(state);
    if (custom.length > 0) {
      const info: FlowScreenInfo = { state, session: this.d.flow.session, result: this.d.match.result, flow: this.d.flow };
      for (const screen of custom) screen.show(info);
      this.shownCustom = [...custom];
      return;
    }
    const key = STATE_TO_BUILTIN[state];
    if (!key) return;
    this.populate(key);
    this.screens[key].style.display = 'flex';
  }

  /** Called every frame with the real delta; refreshes the match strip a few times per second. */
  update(realDt: number): void {
    this.statusTimer += realDt;
    if (this.statusTimer < 0.25) return;
    this.statusTimer = 0;
    const m = this.d.match;
    const state = this.d.flow.state;
    const inMatch = state === 'matchPreparation' || state === 'matchActive' || (m.phase !== 'idle' && (state === 'playerDead' || state === 'paused') && this.d.flow.session?.mode === 'battleRoyale');
    if (!inMatch || this.overlay) {
      this.statusStrip.style.display = 'none';
      return;
    }
    const local = m.getParticipant(m.localId);
    this.statusStrip.textContent =
      m.phase === 'preparation'
        ? `MATCH STARTS IN ${Math.ceil(m.preparationRemaining)}s · ${m.totalCount} READY`
        : `ALIVE ${m.aliveCount}/${m.totalCount} · KILLS ${local?.kills ?? 0} · ${formatDuration(m.elapsedSeconds)}`;
    this.statusStrip.style.display = 'block';
  }

  async refreshContinueButton(): Promise<void> {
    const { save } = this.d;
    const [hasSave, slots] = await Promise.all([save.hasSave(), save.listSlots()]);
    const selected = slots.find((entry) => entry.slot === save.activeSlot);
    this.continueBtn.disabled = !hasSave;
    this.slotStatus.textContent = selected ? `Saved locally · ${new Date(selected.savedAt).toLocaleString()}` : 'Empty slot · New Journey will create a save here';
  }

  closeOverlay(): boolean {
    if (!this.overlay) return false;
    if (this.overlay === 'settings') this.closeSettings();
    else {
      this.overlay = null;
      this.render();
    }
    return true;
  }

  openSettings(): void {
    this.buildSettingsContent();
    this.overlay = 'settings';
    this.render();
  }

  dispose(): void {
    for (const off of this.offs) off();
    for (const screen of this.shownCustom) screen.hide();
    for (const el of [...Object.values(this.screens), this.settingsScreen, this.infoScreen, this.statusStrip]) el.remove();
    this.style.remove();
  }

  // ───────────── building blocks ─────────────

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  private button(label: string, onClick: () => void, sound = 'ui.click'): HTMLButtonElement {
    const b = this.el('button', 'ew-btn', label);
    b.addEventListener('click', () => {
      this.d.getAudio()?.play(sound);
      onClick();
    });
    return b;
  }

  private shell(cls: string, background: string, zIndex?: number): HTMLElement {
    const s = this.el('div', cls);
    s.style.cssText = `display:none;background:${background}${zIndex ? `;z-index:${zIndex}` : ''}`;
    return s;
  }

  private fill(key: BuiltIn, ...children: Node[]): void {
    this.screens[key].replaceChildren(...children);
  }

  private stat(label: string, value: string): [HTMLElement, HTMLElement] {
    return [this.el('span', '', label), this.el('b', '', value)];
  }

  private populate(key: BuiltIn): void {
    switch (key) {
      case 'menu': void this.refreshContinueButton(); break;
      case 'lobby': this.fillLobby(); break;
      case 'character': this.fillCharacterSelect(); break;
      case 'pause': this.fillPause(); break;
      case 'death': this.fillDeath(); break;
      case 'outcome': this.fillOutcome(); break;
      case 'results': this.fillResults(); break;
      case 'loading': this.loadingBar.style.width = '0%'; this.loadingLabel.textContent = 'PREPARING YOUR WORLD…'; break;
    }
  }

  // ───────────── screens ─────────────

  private buildMenu(): HTMLElement {
    const { profile, flow, save, events } = this.d;
    const s = this.el('div', 'ew-screen ew-main-menu');
    s.style.cssText = 'background:linear-gradient(90deg,rgba(5,9,11,.82) 0%,rgba(5,9,11,.48) 42%,rgba(5,9,11,.10) 100%),linear-gradient(0deg,rgba(5,9,11,.48),transparent 60%);display:none';
    this.seedInput = this.el('input', 'ew-input');
    this.seedInput.placeholder = 'World seed (optional)';
    this.seedInput.setAttribute('aria-label', 'World seed (optional)');
    this.seedInput.maxLength = 32;
    const nameInput = this.el('input', 'ew-input');
    nameInput.type = 'text';
    nameInput.maxLength = 18;
    nameInput.setAttribute('autocomplete', 'nickname');
    nameInput.placeholder = 'Local guest name';
    nameInput.setAttribute('aria-label', 'Local guest name');
    nameInput.value = profile.name;
    nameInput.addEventListener('change', () => {
      nameInput.value = profile.setName(nameInput.value);
      if (!profile.persistent) events.emit('ui:toast', { message: 'This browser session cannot persist the local guest name.', kind: 'info' });
    });

    this.slotSelect = this.el('select', 'ew-input');
    // Keep the previous default save visible so an upgrade never strands an existing world.
    for (const { value, label } of SAVE_SLOTS) {
      const option = this.el('option', '', label);
      option.value = value;
      this.slotSelect.append(option);
    }
    this.slotSelect.value = profile.slot;
    this.slotSelect.addEventListener('change', () => {
      save.setActiveSlot(this.slotSelect.value);
      profile.setSlot(this.slotSelect.value);
      void this.refreshContinueButton();
    });

    const outfitSelect = this.el('select', 'ew-input');
    for (const { value, label } of OUTFIT_CHOICES) {
      const option = this.el('option', '', label);
      option.value = value;
      outfitSelect.append(option);
    }
    outfitSelect.value = profile.outfit;
    outfitSelect.addEventListener('change', () => {
      profile.setOutfit(outfitSelect.value);
      events.emit('player:outfitChanged', { color: Number(outfitSelect.value) });
      if (!profile.persistent) events.emit('ui:toast', { message: 'This browser session cannot persist the outfit selection.', kind: 'info' });
    });

    this.continueBtn = this.button('↻  RESUME OPERATION', () => void this.continueGame());
    this.continueBtn.disabled = true;
    this.importInput = this.el('input', 'ew-input');
    this.importInput.type = 'file';
    this.importInput.accept = '.json,application/json';
    this.importInput.hidden = true;
    this.importInput.addEventListener('change', () => void this.importWorld());

    const help = this.el(
      'div',
      'ew-help ew-menu-help',
      this.d.isTouch
        ? 'LEFT STICK MOVE · RIGHT SIDE LOOK · JUMP · USE · HIT · HOOK · TETHER · RUN · CROUCH · VIEW · MENU'
        : 'WASD MOVE · MOUSE LOOK · SPACE JUMP · SHIFT SPRINT · E INTERACT · I INVENTORY · C CRAFT · T RESEARCH · ESC PAUSE',
    );
    const label = (text: string, input: HTMLElement): HTMLElement => {
      const l = this.el('label', 'ew-menu-field-label', text);
      l.append(input);
      return l;
    };
    this.slotStatus = this.el('div', 'ew-menu-slot-status', 'Checking local save…');
    const actions = this.el('div', 'ew-menu-actions');
    actions.append(
      this.button('▶  DEPLOY · NEW JOURNEY', () => void this.startNew(), 'ui.confirm'),
      this.continueBtn,
      this.button('⚔  BATTLE LOBBY', () => flow.openLobby()),
      this.button('◇  CO-OP · UP TO 4 PLAYERS', () => events.emit('multiplayer:open', {})),
      this.button('⇧  IMPORT WORLD DATA', () => this.importInput.click()),
      this.button('⚙  SYSTEM SETTINGS', () => this.openSettings()),
      this.button('▤  FIELD MANUAL', () => this.openInfo('HOW TO PLAY', 'Explore the starter region and gather nearby resources. Animals leave you alone for your first three days, and always near your start camp. After that stripe cats, boar and wolves farther out will attack; you cannot fight them yet, so keep your distance or run back. On phones, use the left joystick to move and drag the right side to look. Tap USE to gather/interact; hold RUN or CROUCH; tap JUMP, HIT, HOOK or TETHER for actions. MENU opens Inventory, Crafting, Research, Structures, Block Build, Expeditions and other panels. Save regularly and export backups from the pause menu. The Battle Lobby starts offline matches: last team standing wins.')),
      this.button('✦  CREDITS & INTEL', () => this.openInfo('CREDITS', 'EMBERWAKE is an original, offline-first survival and civilization game. Procedural visuals and simulation are generated locally. Three.js is used for 3D rendering. No tracking, paid services or external game servers are required.')),
    );
    s.append(
      this.el('div', 'ew-menu-eyebrow', 'FRONTIER OPERATIONS  /  A NEW WORLD AFTER THE LONG STILLNESS'),
      this.el('div', 'ew-title ew-menu-title', 'EMBERWAKE'),
      this.el('div', 'ew-sub ew-menu-sub', 'RISE OF CIVILIZATION  •  THE GREAT PETRIFICATION'),
      this.el('p', 'ew-menu-copy', 'Deploy into Auren. Explore a vast overgrown frontier, survive its changing conditions and rebuild the world. Your journey, world state and progress remain on this device.'),
      label('LOCAL GUEST PROFILE · THIS DEVICE ONLY', nameInput),
      label('SURVIVOR FIELD OUTFIT', outfitSelect),
      label('LOCAL SAVE SLOT', this.slotSelect),
      this.slotStatus,
      actions,
      this.seedInput,
      this.importInput,
      help,
      this.el('div', 'ew-menu-footer', 'EXPLORE  /  SURVIVE  /  DISCOVER  /  REBUILD     •     VOICE CHAT: OPTIONAL · CO-OP SESSIONS ONLY'),
    );
    return s;
  }

  private buildLoading(): HTMLElement {
    const screen = this.shell('ew-screen ew-loading-screen', 'rgba(4,7,9,.94)', 60);
    this.loadingLabel = this.el('div', 'ew-sub', 'PREPARING YOUR WORLD…');
    this.loadingBar = document.createElement('i');
    const bar = this.el('div', 'ew-flow-bar');
    bar.append(this.loadingBar);
    screen.append(this.el('div', 'ew-title', 'EMBERWAKE'), this.loadingLabel, bar, this.el('p', 'ew-menu-copy', 'TIP · Observe, gather, experiment and record discoveries. Your first tools are made from materials found nearby.'));
    return screen;
  }

  private fillLobby(): void {
    const { flow, profile } = this.d;
    const stats = profile.stats;
    const grid = this.el('div', 'ew-flow-stats');
    for (const pair of [
      this.stat('Operative', `${profile.name} · ${CHARACTERS[profile.characterId].name}`),
      this.stat('Matches', String(stats.matchesPlayed)),
      this.stat('Victories', String(stats.victories)),
      this.stat('Best placement', stats.bestPlacement ? `#${stats.bestPlacement}` : '—'),
      this.stat('Eliminations', String(stats.kills)),
    ]) grid.append(...pair);
    const team = this.el('select', 'ew-input');
    for (const [value, text] of [['1', 'Solo'], ['2', 'Duo'], ['4', 'Squad']] as const) {
      const option = this.el('option', '', text);
      option.value = value;
      team.append(option);
    }
    team.value = String(this.teamSize);
    team.addEventListener('change', () => (this.teamSize = Number(team.value)));
    const teamLabel = this.el('label', 'ew-menu-field-label', 'TEAM SIZE');
    teamLabel.append(team);
    this.fill(
      'lobby',
      this.el('div', 'ew-title', 'BATTLE LOBBY'),
      this.el('div', 'ew-sub', 'LAST TEAM STANDING · OFFLINE MATCH'),
      grid,
      teamLabel,
      this.button('⚔  START MATCH', () => void flow.startMatch({ teamSize: this.teamSize }), 'ui.confirm'),
      this.button('☻  CHARACTER', () => flow.openCharacterSelect()),
      this.button('◀  MAIN MENU', () => flow.openMainMenu(), 'ui.back'),
    );
  }

  private fillCharacterSelect(): void {
    const { flow, profile } = this.d;
    const buttons = (Object.keys(CHARACTERS) as CharacterId[]).map((id) => {
      const b = this.button('', () => {
        flow.selectCharacter(id);
        this.fillCharacterSelect();
      });
      b.classList.add('ew-flow-pick');
      b.setAttribute('aria-pressed', String(profile.characterId === id));
      b.textContent = `${profile.characterId === id ? '◆ ' : ''}${CHARACTERS[id].name}`;
      b.append(this.el('small', '', CHARACTERS[id].role));
      return b;
    });
    this.fill(
      'character',
      this.el('div', 'ew-title', 'OPERATIVE'),
      this.el('div', 'ew-sub', 'CHOOSE WHO DEPLOYS'),
      ...buttons,
      this.button('✔  CONFIRM', () => flow.openLobby(), 'ui.confirm'),
    );
  }

  private fillPause(): void {
    const { flow } = this.d;
    const inMatch = flow.session?.mode === 'battleRoyale';
    const items: Node[] = [this.el('div', 'ew-title', 'PAUSED'), this.button('Resume', () => flow.resume(), 'ui.confirm')];
    if (!inMatch) {
      items.push(this.button('Save Game', () => void this.manualSave()), this.button('Export World Save', () => void this.exportWorld()));
    }
    items.push(this.button('⚙  SYSTEM SETTINGS', () => this.openSettings()));
    items.push(inMatch ? this.button('Abandon match', () => flow.abandonMatch(), 'ui.back') : this.button('Logout · Save & Return to Hub', () => void flow.returnToMainMenu(), 'ui.back'));
    this.fill('pause', ...items);
  }

  private fillDeath(): void {
    const { flow, match } = this.d;
    if (flow.session?.mode === 'battleRoyale') {
      const placement = match.getParticipant(match.localId)?.placement;
      this.fill(
        'death',
        this.el('div', 'ew-title', 'ELIMINATED'),
        this.el('div', 'ew-sub', placement ? `Placed #${placement} · ${match.aliveCount} still fighting` : 'Your team is out of the match'),
        this.button('Continue', () => flow.abandonMatch(), 'ui.confirm'),
      );
      return;
    }
    const cause = flow.lastDeathCause;
    this.fill(
      'death',
      this.el('div', 'ew-title', 'YOU DIED'),
      this.el('div', 'ew-sub', cause ? `Cause: ${DEATH_CAUSES[cause] ?? cause}` : 'The frontier is unforgiving.'),
      this.button('Respawn at camp', () => flow.respawn(), 'ui.confirm'),
      this.button('Return to Hub', () => void flow.returnToMainMenu(), 'ui.back'),
    );
  }

  private fillOutcome(): void {
    const result = this.d.match.result;
    const victory = this.d.flow.state === 'victory';
    this.fill(
      'outcome',
      this.el('div', 'ew-title', victory ? 'VICTORY' : 'DEFEAT'),
      this.el('div', 'ew-sub', result ? (victory ? 'Last team standing' : `Placed #${result.placement} of ${result.totalTeams}`) : ''),
      this.button('Continue', () => this.d.flow.showResults(), 'ui.confirm'),
    );
  }

  private fillResults(): void {
    const { flow, profile, match } = this.d;
    const result: MatchResult | null = match.result;
    const grid = this.el('div', 'ew-flow-stats');
    if (result) {
      for (const pair of [
        this.stat('Outcome', result.outcome === 'victory' ? 'Victory' : 'Defeat'),
        this.stat('Placement', `#${result.placement} of ${result.totalTeams}`),
        this.stat('Eliminations', String(result.kills)),
        this.stat('Damage dealt', String(result.damageDealt)),
        this.stat('Survived', formatDuration(result.survivalSeconds)),
        this.stat('Map seed', String(result.seed)),
      ]) grid.append(...pair);
    }
    const career = this.el('div', 'ew-flow-stats');
    const s = profile.stats;
    for (const pair of [this.stat('Career matches', String(s.matchesPlayed)), this.stat('Career victories', String(s.victories)), this.stat('Best placement', s.bestPlacement ? `#${s.bestPlacement}` : '—')]) career.append(...pair);
    this.fill(
      'results',
      this.el('div', 'ew-title', 'RESULTS'),
      grid,
      career,
      this.button('Return to Lobby', () => void flow.returnToLobby(), 'ui.confirm'),
      this.button('Main Menu', () => void flow.returnToMainMenu(), 'ui.back'),
    );
  }

  // ───────────── settings / info ─────────────

  private buildSettingsContent(): void {
    const { settings } = this.d;
    const v = settings.values;
    const select = (label: string, options: ReadonlyArray<readonly [string, string]>, current: string, apply: (value: string) => void): HTMLElement => {
      const wrap = this.el('label', 'ew-menu-field-label', label);
      const input = this.el('select', 'ew-input');
      for (const [value, text] of options) {
        const o = this.el('option', '', text);
        o.value = value;
        input.append(o);
      }
      input.value = current;
      input.addEventListener('change', () => apply(input.value));
      wrap.append(input);
      return wrap;
    };
    const toggle = (label: string, checked: boolean, apply: (value: boolean) => void): HTMLElement => {
      const wrap = this.el('label', 'ew-menu-field-label', label);
      const input = this.el('input', 'ew-input');
      input.type = 'checkbox';
      input.checked = checked;
      input.style.width = '24px';
      input.addEventListener('change', () => apply(input.checked));
      wrap.append(input);
      return wrap;
    };
    const slider = (label: string, value: number, apply: (value: number) => void): HTMLElement => {
      const wrap = this.el('label', 'ew-menu-field-label', label);
      const input = this.el('input', 'ew-input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(value * 100));
      input.addEventListener('input', () => apply(Number(input.value) / 100));
      wrap.append(input);
      return wrap;
    };
    const patch = (p: SettingsPatch): void => settings.update(p);
    const readout = this.el('p', 'ew-menu-copy', '');
    readout.setAttribute('role', 'status'); readout.setAttribute('data-testid', 'render-readout');
    const refreshReadout = (): void => {
      const r = runtimeSettings.renderReadout;
      const target = r.targetHeight ? (r.targetReached ? ` · ${r.targetHeight}p target met` : ` · ${r.targetHeight}p target NOT reached (device limit, tier or adaptive scaling)`) : '';
      readout.textContent = r.bufferWidth ? `Actual render buffer ${r.bufferWidth}×${r.bufferHeight} (pixel ratio ${r.pixelRatio.toFixed(2)}, ${r.viewChunks} chunks)${target}. Premium presets and targets apply on the High tier only.` : 'Render size is reported once the game is running.';
    };
    refreshReadout();
    const note = this.el('p', 'ew-menu-copy', '');
    const refreshNote = (): void => {
      const quality = settings.values.quality;
      const wantsShadows = quality !== 'auto' && QUALITY_PROFILES[quality].shadows;
      note.textContent = `Settings are stored locally on this device. Graphics and audio changes apply immediately${wantsShadows && !this.d.bootShadows ? '; shadows switch on after the next restart' : ''}. Remappable controls are not available yet.`;
    };
    refreshNote();
    this.settingsScreen.replaceChildren(
      this.el('div', 'ew-title', 'SETTINGS'),
      select('GRAPHICS QUALITY', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], v.quality, (x) => { patch({ quality: x as SettingsPatch['quality'] }); refreshNote(); refreshReadout(); }),
      select('PREMIUM PRESET (High tier)', [['standard', 'Standard'], ['ultra', 'Ultra (+1 view distance)'], ['cinematic', 'Cinematic (+2 view distance)']], getRenderPrefs().premium, (x) => { setRenderPrefs({ premium: x as PremiumPreset }); refreshReadout(); }),
      select('VISUAL STYLE', [['auto', 'Auto (cel look on Medium and High)'], ['anime', 'Cel / anime-inspired'], ['realistic', 'Realistic']], getRenderPrefs().style, (x) => { setRenderPrefs({ style: x as 'auto' | 'anime' | 'realistic' }); }),
      toggle('AMBIENT OCCLUSION (High tier only, slower)', getRenderPrefs().ambientOcclusion, (x) => { setRenderPrefs({ ambientOcclusion: x }); }),
      select('TARGET RESOLUTION (High tier, desktop)', [['0', 'Device native'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K (3840×2160)']], String(getRenderPrefs().targetHeight), (x) => { setRenderPrefs({ targetHeight: Number(x) as TargetHeight }); refreshReadout(); }),
      readout,
      toggle('ADAPTIVE RESOLUTION', v.adaptiveQuality, (x) => patch({ adaptiveQuality: x })),
      select('FRAME RATE LIMIT', [['0', 'Display rate'], ['30', '30 fps (saves battery)'], ['45', '45 fps'], ['60', '60 fps']], String(v.fpsCap), (x) => patch({ fpsCap: Number(x) as 0 | 30 | 45 | 60 })),
      select('INTERFACE SIZE', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], v.uiScale, (x) => patch({ uiScale: x as SettingsPatch['uiScale'] })),
      toggle('REDUCE MOTION', v.reducedMotion, (x) => patch({ reducedMotion: x })),
      slider('MASTER VOLUME', v.audio.master, (x) => patch({ audio: { master: x } })),
      slider('MUSIC VOLUME', v.audio.music, (x) => patch({ audio: { music: x } })),
      slider('EFFECTS VOLUME', v.audio.sfx, (x) => patch({ audio: { sfx: x } })),
      toggle('MUTE ALL AUDIO', v.audio.muted, (x) => patch({ audio: { muted: x } })),
      note,
      this.button('Save & Return', () => this.closeSettings(), 'ui.back'),
    );
  }

  private closeSettings(): void {
    if (!this.d.settings.persist()) this.d.events.emit('ui:toast', { message: 'Settings could not be saved by this browser.', kind: 'info' });
    this.overlay = null;
    this.render();
  }

  private openInfo(title: string, body: string): void {
    this.infoScreen.replaceChildren(this.el('div', 'ew-title', title), this.el('p', 'ew-menu-copy', body), this.button('Back', () => this.closeOverlay(), 'ui.back'));
    this.overlay = 'info';
    this.render();
  }

  // ───────────── actions ─────────────

  private async startNew(): Promise<void> {
    void this.requestPersistentStorage();
    await this.d.flow.startExploration({ isNew: true, seed: this.d.parseSeed(this.seedInput.value) });
  }

  private async continueGame(): Promise<void> {
    void this.requestPersistentStorage();
    await this.d.flow.startExploration({ isNew: false });
  }

  private async manualSave(): Promise<void> {
    const { save, events } = this.d;
    const ok = await save.save(undefined, 'manual');
    if (!ok) events.emit('ui:toast', { message: 'Save failed.', kind: 'warning' });
    else if (save.lastSaveWarnings.length > 0) events.emit('ui:toast', { message: `Game saved, but ${save.lastSaveWarnings.join(', ')} kept its previous state.`, kind: 'warning' });
    else events.emit('ui:toast', { message: 'Game saved.', kind: 'success' });
  }

  private async exportWorld(): Promise<void> {
    const { save, events } = this.d;
    if (!(await save.save(undefined, 'manual'))) {
      events.emit('ui:toast', { message: 'Could not save the world before export.', kind: 'warning' });
      return;
    }
    const json = await save.exportSave();
    if (!json) {
      events.emit('ui:toast', { message: 'No valid world save was available to export.', kind: 'warning' });
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = this.el('a');
    link.href = url;
    link.download = `emberwake-world-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    events.emit('ui:toast', { message: 'World save exported.', kind: 'success' });
  }

  private async importWorld(): Promise<void> {
    const { save, events } = this.d;
    const file = this.importInput.files?.[0];
    this.importInput.value = '';
    if (!file) return;
    if (file.size > 50_000_000) {
      events.emit('ui:toast', { message: 'Import rejected: world-save files must be 50 MB or smaller.', kind: 'warning' });
      return;
    }
    try {
      const imported = await save.importSave(await file.text());
      if (imported) {
        await this.refreshContinueButton();
        events.emit('ui:toast', { message: 'World save imported. Select Continue to load it.', kind: 'success' });
      } else {
        events.emit('ui:toast', { message: 'Import rejected: the file is invalid or incompatible.', kind: 'warning' });
      }
    } catch {
      events.emit('ui:toast', { message: 'Could not read that world-save file.', kind: 'warning' });
    }
  }

  private async requestPersistentStorage(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    const { events } = this.d;
    try {
      if (!(await navigator.storage.persist())) events.emit('ui:toast', { message: 'Browser storage persistence was not granted. Export regular world backups to avoid data loss.', kind: 'info' });
    } catch {
      events.emit('ui:toast', { message: 'Browser storage persistence is unavailable. Export regular world backups.', kind: 'info' });
    }
  }
}
