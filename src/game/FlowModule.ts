import { DEFAULT_SEED } from '@/config/constants';
import { SettingsStore, type PlayerSettings } from './SettingsStore';
import { WorldStreamingToken } from '@/world/WorldModule';
import type { PlayerController } from '@/player/PlayerModule';
import type { WorldService } from '@/world/WorldService';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

/** Parses user seed text: digits => number, other text => stable string hash, empty => random. */
export function parseSeed(text: string): number {
  const t = text.trim();
  if (t === '') return Math.floor(Math.random() * 0xffffffff) >>> 0;
  if (/^\d+$/.test(t)) return Number(t) >>> 0;
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
}

export class FlowModule implements GameModule {
  readonly id = 'flow';
  readonly dependsOn = ['save', 'game', 'ui', 'world', 'player', 'input', 'interaction', 'hud', 'gameplay', 'civilization'] as const;
  private ctx!: GameContext;
  private menu!: HTMLElement;
  private pauseScreen!: HTMLElement;
  private continueBtn!: HTMLButtonElement;
  private seedInput!: HTMLInputElement;
  private importInput!: HTMLInputElement;
  private profileNameInput!: HTMLInputElement;
  private slotSelect!: HTMLSelectElement;
  private outfitSelect!: HTMLSelectElement;
  private slotStatus!: HTMLElement;
  private settingsScreen!: HTMLElement;
  private loadingScreen!: HTMLElement;
  private infoScreen!: HTMLElement;
  private settingsStore!: SettingsStore;
  private settings!: PlayerSettings;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const root = ctx.services.get(Tokens.Ui).root;
    this.settingsStore = new SettingsStore(this.getLocalStorage());
    this.settings = this.settingsStore.load();
    this.menu = this.buildMenu();
    this.pauseScreen = this.buildPause();
    this.settingsScreen = this.buildSettings();
    this.loadingScreen = this.buildLoading();
    this.infoScreen = this.buildInfo();
    root.append(this.menu, this.pauseScreen, this.settingsScreen, this.loadingScreen, this.infoScreen);
    this.applySettings();
    this.applySavedOutfit();

    ctx.events.on('game:phaseChanged', ({ to }) => {
      if (this.settingsScreen.style.display === 'flex' || this.infoScreen.style.display === 'flex') return;
      this.menu.style.display = to === 'menu' ? 'flex' : 'none';
      this.pauseScreen.style.display = to === 'paused' ? 'flex' : 'none';
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && ctx.services.get(Tokens.Game).phase === 'playing') this.pause();
    });
    void this.boot();
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = this.el('button', 'ew-btn', label);
    b.addEventListener('click', onClick);
    return b;
  }

  private buildMenu(): HTMLElement {
    const s = this.el('div', 'ew-screen ew-main-menu');
    s.style.cssText = 'background:linear-gradient(90deg,rgba(5,9,11,.82) 0%,rgba(5,9,11,.48) 42%,rgba(5,9,11,.10) 100%),linear-gradient(0deg,rgba(5,9,11,.48),transparent 60%);display:none';
    this.seedInput = this.el('input', 'ew-input');
    this.seedInput.placeholder = 'World seed (optional)';
    this.seedInput.maxLength = 32;
    this.profileNameInput = this.el('input', 'ew-input');
    this.profileNameInput.type = 'text';
    this.profileNameInput.maxLength = 18;
    this.profileNameInput.setAttribute('autocomplete', 'nickname');
    this.profileNameInput.placeholder = 'Local guest name';
    this.profileNameInput.value = this.readProfileName();
    this.profileNameInput.addEventListener('change', () => this.persistProfileName());

    this.slotSelect = this.el('select', 'ew-input');
    // Keep the previous default save visible so an upgrade never strands an existing world.
    for (const [value, label] of [['autosave', 'Existing Quick Save'], ['journey-1', 'Journey Slot 1'], ['journey-2', 'Journey Slot 2'], ['journey-3', 'Journey Slot 3']]) {
      const option = this.el('option', '', label);
      option.value = value;
      this.slotSelect.append(option);
    }
    this.slotSelect.value = this.readSelectedSlot();
    this.slotSelect.addEventListener('change', () => {
      this.ctx.services.get(Tokens.Save).setActiveSlot(this.slotSelect.value);
      try {
        localStorage.setItem('emberwake.profile.slot', this.slotSelect.value);
      } catch {
        // The active slot still works for this session if browser storage is unavailable.
      }
      void this.refreshContinueButton();
    });

    this.outfitSelect = this.el('select', 'ew-input');
    for (const [value, label] of [['0x46534d', 'Moss field jacket'], ['0x765044', 'Rust expedition jacket'], ['0x46576f', 'Slate expedition jacket']]) {
      const option = this.el('option', '', label);
      option.value = value;
      this.outfitSelect.append(option);
    }
    this.outfitSelect.value = this.readOutfitColor();
    this.outfitSelect.addEventListener('change', () => {
      const color = Number(this.outfitSelect.value);
      this.ctx.events.emit('player:outfitChanged', { color });
      this.persistOutfitColor();
    });
    this.continueBtn = this.button('Continue Journey', () => void this.continueGame());
    this.importInput = this.el('input', 'ew-input');
    this.importInput.type = 'file';
    this.importInput.accept = '.json,application/json';
    this.importInput.hidden = true;
    this.importInput.addEventListener('change', () => void this.importWorld());
    this.continueBtn.disabled = true;

    const touch = this.ctx.services.get(Tokens.Input).isTouch;
    const help = this.el(
      'div',
      'ew-help ew-menu-help',
      touch
        ? 'Left thumb: move · Right thumb: look · JUMP · USE · HIT · HOOK · TETHER · RUN · VIEW · hold CROUCH to crouch'
        : 'WASD move · Mouse look · Space jump · Shift run · Ctrl crouch · E interact · I inventory · C craft · T research · B structures · G blocks · J journal · M sites · L people · N events · O civilization · H climate · K stockpile · Esc pause',
    );
    const eyebrow = this.el('div', 'ew-menu-eyebrow', 'A NEW WORLD AFTER THE LONG STILLNESS');
    const title = this.el('div', 'ew-title ew-menu-title', 'EMBERWAKE');
    const subtitle = this.el('div', 'ew-sub ew-menu-sub', 'THE GREAT PETRIFICATION');
    const description = this.el('p', 'ew-menu-copy', 'Humanity vanished. Nature inherited the world. One awakening can begin the work of rebuilding it — with observation, invention and the courage to learn.');
    const profileLabel = this.el('label', 'ew-menu-field-label', 'LOCAL GUEST PROFILE · THIS DEVICE ONLY');
    profileLabel.append(this.profileNameInput);
    const outfitLabel = this.el('label', 'ew-menu-field-label', 'SURVIVOR FIELD OUTFIT');
    outfitLabel.append(this.outfitSelect);
    const slotLabel = this.el('label', 'ew-menu-field-label', 'LOCAL SAVE SLOT');
    slotLabel.append(this.slotSelect);
    this.slotStatus = this.el('div', 'ew-menu-slot-status', 'Checking local save…');
    const actions = this.el('div', 'ew-menu-actions');
    actions.append(
      this.button('Begin New Journey', () => this.startNew()),
      this.continueBtn,
      this.button('Duo Co-op · 2 Players (Experimental)', () => this.ctx.events.emit('multiplayer:open', {})),
      this.button('Import World Save', () => this.importInput.click()),
      this.button('Settings', () => this.openSettings()),
      this.button('How to Play', () => this.openInfo('HOW TO PLAY', 'Explore the starter region and gather nearby resources. On phones, use the left joystick to move and drag the right side to look. Tap USE to gather/interact; hold RUN or CROUCH; tap JUMP, HIT, HOOK or TETHER for actions. MENU opens Inventory, Crafting, Research, Structures, Block Build, Expeditions and other panels. Save regularly and export backups from the pause menu.')),
      this.button('Credits', () => this.openInfo('CREDITS', 'EMBERWAKE is an original, offline-first survival and civilization game. Procedural visuals and simulation are generated locally. Three.js is used for 3D rendering. No tracking, paid services or external game servers are required.')),
    );
    const footer = this.el('div', 'ew-menu-footer', 'EXPLORE · EXPERIMENT · REVIVE · REBUILD');
    s.append(eyebrow, title, subtitle, description, profileLabel, outfitLabel, slotLabel, this.slotStatus, actions, this.seedInput, this.importInput, help, footer);
    return s;
  }

  private buildPause(): HTMLElement {
    const s = this.el('div', 'ew-screen');
    s.style.cssText = 'background:rgba(8,10,16,.6);display:none';
    s.append(
      this.el('div', 'ew-title', 'PAUSED'),
      this.button('Resume', () => this.resume()),
      this.button('Save Game', () => void this.manualSave()),
      this.button('Export World Save', () => void this.exportWorld()),
      this.button('Settings', () => this.openSettings()),
      this.button('Logout · Save & Return to Hub', () => void this.toMenu()),
    );
    return s;
  }

  private getLocalStorage(): Storage | undefined {
    try { return window.localStorage; } catch { return undefined; }
  }

  private buildSettings(): HTMLElement {
    const screen = this.el('div', 'ew-screen ew-settings-screen');
    screen.style.cssText = 'display:none;background:rgba(5,8,10,.94);z-index:50';
    const title = this.el('div', 'ew-title', 'SETTINGS');
    const qualityLabel = this.el('label', 'ew-menu-field-label', 'GRAPHICS QUALITY');
    const quality = this.el('select', 'ew-input');
    for (const [value, label] of [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]) {
      const option = this.el('option', '', label); option.value = value; quality.append(option);
    }
    quality.value = this.settings.quality;
    quality.addEventListener('change', () => { this.settings.quality = quality.value as PlayerSettings['quality']; this.applySettings(); });
    qualityLabel.append(quality);

    const scaleLabel = this.el('label', 'ew-menu-field-label', 'INTERFACE SIZE');
    const scale = this.el('select', 'ew-input');
    for (const [value, label] of [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]) {
      const option = this.el('option', '', label); option.value = value; scale.append(option);
    }
    scale.value = this.settings.uiScale;
    scale.addEventListener('change', () => { this.settings.uiScale = scale.value as PlayerSettings['uiScale']; this.applySettings(); });
    scaleLabel.append(scale);

    const motionLabel = this.el('label', 'ew-menu-field-label', 'REDUCE MOTION');
    const motion = this.el('input', 'ew-input');
    motion.type = 'checkbox'; motion.checked = this.settings.reducedMotion; motion.style.width = '24px';
    motion.addEventListener('change', () => { this.settings.reducedMotion = motion.checked; this.applySettings(); });
    motionLabel.append(motion);
    const note = this.el('p', 'ew-menu-copy', 'Settings are stored locally on this device. Graphics changes apply immediately. Audio mixing and remappable controls are not available yet.');
    screen.append(title, qualityLabel, scaleLabel, motionLabel, note,
      this.button('Save & Return', () => this.closeSettings()));
    return screen;
  }

  private buildLoading(): HTMLElement {
    const screen = this.el('div', 'ew-screen ew-loading-screen');
    screen.style.cssText = 'display:none;background:rgba(4,7,9,.94);z-index:60';
    screen.append(this.el('div', 'ew-title', 'EMBERWAKE'), this.el('div', 'ew-sub', 'PREPARING YOUR WORLD…'), this.el('p', 'ew-menu-copy', 'TIP · Observe, gather, experiment and record discoveries. Your first tools are made from materials found nearby.'));
    return screen;
  }

  private buildInfo(): HTMLElement {
    const screen = this.el('div', 'ew-screen ew-info-screen');
    screen.style.cssText = 'display:none;background:rgba(5,8,10,.96);z-index:55';
    return screen;
  }

  private openSettings(): void {
    this.menu.style.display = 'none'; this.pauseScreen.style.display = 'none';
    this.infoScreen.style.display = 'none'; this.settingsScreen.style.display = 'flex';
  }

  private closeSettings(): void {
    const saved = this.settingsStore.save(this.settings);
    if (!saved) this.ctx.events.emit('ui:toast', { message: 'Settings could not be saved by this browser.', kind: 'info' });
    this.settingsScreen.style.display = 'none';
    const phase = this.ctx.services.get(Tokens.Game).phase;
    this.menu.style.display = phase === 'menu' ? 'flex' : 'none';
    this.pauseScreen.style.display = phase === 'paused' ? 'flex' : 'none';
  }

  private openInfo(title: string, body: string): void {
    this.menu.style.display = 'none'; this.pauseScreen.style.display = 'none';
    this.infoScreen.replaceChildren(this.el('div', 'ew-title', title), this.el('p', 'ew-menu-copy', body),
      this.button('Back', () => {
        this.infoScreen.style.display = 'none';
        this.menu.style.display = this.ctx.services.get(Tokens.Game).phase === 'menu' ? 'flex' : 'none';
        this.pauseScreen.style.display = this.ctx.services.get(Tokens.Game).phase === 'paused' ? 'flex' : 'none';
      }));
    this.infoScreen.style.display = 'flex';
  }

  private showLoading(): void { this.loadingScreen.style.display = 'flex'; }
  private hideLoading(): void { this.loadingScreen.style.display = 'none'; }

  private applySettings(): void {
    if (!this.ctx) return;
    const quality = this.settings.quality === 'auto' ? this.ctx.config.quality : this.settings.quality;
    const profiles = {
      low: { pixelRatio: 1.0, shadows: false, far: 3 * 64 + 256 },
      medium: { pixelRatio: 1.35, shadows: false, far: 5 * 64 + 256 },
      high: { pixelRatio: 1.75, shadows: true, far: 6 * 64 + 256 },
    } as const;
    const profile = profiles[quality];
    this.ctx.render.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.pixelRatio));
    this.ctx.render.renderer.shadowMap.enabled = profile.shadows;
    this.ctx.render.camera.far = profile.far;
    this.ctx.render.camera.updateProjectionMatrix();
    const root = this.ctx.services.get(Tokens.Ui).root;
    root.style.zoom = this.settings.uiScale === 'small' ? '0.9' : this.settings.uiScale === 'large' ? '1.1' : '1';
    root.classList.toggle('ew-reduced-motion', this.settings.reducedMotion);
  }

  private async boot(): Promise<void> {
    const { services } = this.ctx;
    services.get(Tokens.Game).setPhase('menu');
    services.get(Tokens.Save).setActiveSlot(this.slotSelect.value);
    await this.refreshContinueButton();
  }

  private async refreshContinueButton(): Promise<void> {
    const saves = this.ctx.services.get(Tokens.Save);
    const hasSave = await saves.hasSave();
    const slots = await saves.listSlots();
    const selected = slots.find((entry) => entry.slot === saves.activeSlot);
    this.continueBtn.disabled = !hasSave;
    this.slotStatus.textContent = selected
      ? `Saved locally · ${new Date(selected.savedAt).toLocaleString()}`
      : 'Empty slot · New Journey will create a save here';
  }

  private readProfileName(): string {
    try {
      const saved = localStorage.getItem('emberwake.profile.name')?.trim();
      return saved ? saved.slice(0, 18) : 'Wayfarer';
    } catch {
      return 'Wayfarer';
    }
  }

  private persistProfileName(): void {
    const normalized = this.profileNameInput.value.trim().replace(/\s+/g, ' ').slice(0, 18) || 'Wayfarer';
    this.profileNameInput.value = normalized;
    try {
      localStorage.setItem('emberwake.profile.name', normalized);
    } catch {
      this.ctx.events.emit('ui:toast', { message: 'This browser session cannot persist the local guest name.', kind: 'info' });
    }
  }

  private readOutfitColor(): string {
    try {
      const saved = localStorage.getItem('emberwake.profile.outfit');
      return saved === '0x765044' || saved === '0x46576f' ? saved : '0x46534d';
    } catch {
      return '0x46534d';
    }
  }

  private readSelectedSlot(): string {
    try {
      const saved = localStorage.getItem('emberwake.profile.slot');
      return saved === 'journey-1' || saved === 'journey-2' || saved === 'journey-3' ? saved : 'autosave';
    } catch {
      return 'autosave';
    }
  }

  private persistOutfitColor(): void {
    try {
      localStorage.setItem('emberwake.profile.outfit', this.outfitSelect.value);
    } catch {
      this.ctx.events.emit('ui:toast', { message: 'This browser session cannot persist the outfit selection.', kind: 'info' });
    }
  }

  private applySavedOutfit(): void {
    this.ctx.events.emit('player:outfitChanged', { color: Number(this.outfitSelect.value) });
  }

  private startNew(): void {
    this.showLoading();
    const { services, events } = this.ctx;
    const world = services.get(Tokens.World) as WorldService;
    const player = services.get(Tokens.Player) as PlayerController;
    void this.requestPersistentStorage();
    const seed = parseSeed(this.seedInput.value);
    world.reseed(seed);
    services.get(Tokens.Save).resetAll();
    // Reseed every simulation that owns a random stream after resetAll restores its
    // pristine baseline, but before streaming repopulates resource nodes for the new map.
    events.emit('world:seedChanged', { seed });
    player.respawn();
    services.get(WorldStreamingToken).prepare(player.position.x, player.position.z);
    services.get(Tokens.Game).setPhase('playing');
    events.emit('player:spawned', { position: { ...player.position } });
    events.emit('game:started', { seed, isNew: true });
    void services.get(Tokens.Save).save(undefined, 'auto').then(() => this.refreshContinueButton());
    requestAnimationFrame(() => this.hideLoading());
  }

  private async continueGame(): Promise<void> {
    this.showLoading();
    void this.requestPersistentStorage();
    const { services, events } = this.ctx;
    const ok = await services.get(Tokens.Save).load();
    if (!ok) {
      this.hideLoading();
      events.emit('ui:toast', { message: 'No valid save found.', kind: 'warning' });
      return;
    }
    const world = services.get(Tokens.World) as WorldService;
    const p = services.get(Tokens.Player);
    services.get(WorldStreamingToken).prepare(p.position.x, p.position.z);
    services.get(Tokens.Game).setPhase('playing');
    events.emit('player:spawned', { position: { ...p.position } });
    events.emit('game:started', { seed: world.seed, isNew: false });
    events.emit('ui:toast', { message: 'Game loaded.', kind: 'success' });
    this.hideLoading();
  }

  private pause(): void {
    const g = this.ctx.services.get(Tokens.Game);
    if (g.phase !== 'playing') return;
    g.setPhase('paused');
    void this.ctx.services.get(Tokens.Save).save(undefined, 'auto');
  }
  private resume(): void {
    const g = this.ctx.services.get(Tokens.Game);
    if (g.phase === 'paused') g.setPhase('playing');
  }
  private async manualSave(): Promise<void> {
    const ok = await this.ctx.services.get(Tokens.Save).save(undefined, 'manual');
    this.ctx.events.emit('ui:toast', ok ? { message: 'Game saved.', kind: 'success' } : { message: 'Save failed.', kind: 'warning' });
  }

  private async exportWorld(): Promise<void> {
    const saves = this.ctx.services.get(Tokens.Save);
    const saved = await saves.save(undefined, 'manual');
    if (!saved) {
      this.ctx.events.emit('ui:toast', { message: 'Could not save the world before export.', kind: 'warning' });
      return;
    }
    const json = await saves.exportSave();
    if (!json) {
      this.ctx.events.emit('ui:toast', { message: 'No valid world save was available to export.', kind: 'warning' });
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = this.el('a');
    link.href = url;
    link.download = `emberwake-world-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.ctx.events.emit('ui:toast', { message: 'World save exported.', kind: 'success' });
  }

  private async importWorld(): Promise<void> {
    const file = this.importInput.files?.[0];
    this.importInput.value = '';
    if (!file) return;
    if (file.size > 50_000_000) {
      this.ctx.events.emit('ui:toast', { message: 'Import rejected: world-save files must be 50 MB or smaller.', kind: 'warning' });
      return;
    }
    try {
      const imported = await this.ctx.services.get(Tokens.Save).importSave(await file.text());
      if (imported) {
        await this.refreshContinueButton();
        this.ctx.events.emit('ui:toast', { message: 'World save imported. Select Continue to load it.', kind: 'success' });
      } else {
        this.ctx.events.emit('ui:toast', { message: 'Import rejected: the file is invalid or incompatible.', kind: 'warning' });
      }
    } catch {
      this.ctx.events.emit('ui:toast', { message: 'Could not read that world-save file.', kind: 'warning' });
    }
  }

  private async requestPersistentStorage(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    try {
      const granted = await navigator.storage.persist();
      if (!granted) this.ctx.events.emit('ui:toast', { message: 'Browser storage persistence was not granted. Export regular world backups to avoid data loss.', kind: 'info' });
    } catch {
      this.ctx.events.emit('ui:toast', { message: 'Browser storage persistence is unavailable. Export regular world backups.', kind: 'info' });
    }
  }

  private async toMenu(): Promise<void> {
    const { services } = this.ctx;
    await services.get(Tokens.Save).save(undefined, 'auto');
    services.get(Tokens.Game).setPhase('menu');
    await this.refreshContinueButton();
  }

  update(): void {
    const input = this.ctx.services.get(Tokens.Input);
    if (!input.wasPressed('pause')) return;
    const phase = this.ctx.services.get(Tokens.Game).phase;
    if (phase === 'playing') this.pause();
    else if (phase === 'paused') this.resume();
  }
}

export { DEFAULT_SEED };
