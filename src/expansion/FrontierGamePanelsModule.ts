import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { FrontierBuildToken, type VoxelKind } from './FrontierBuildModule';
import { FrontierEventToken } from './FrontierEvents';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import type { WorldSystem } from '@/civilization/world';
import { NarrativeToken } from '@/narrative/token';
import type { JobId } from '@/civilization/types';
import { ClimateServiceToken } from '@/world/ClimateModule';
import { SettlementStockpileToken } from '@/civilization/FoundationCivilizationModule';
import { ExpeditionToken } from '@/exploration/ExplorationModule';
import { SHIP_PARTS } from '@/exploration/definitions';
import type { CrewRole, ShipPart } from '@/exploration/definitions';
import { Phase5AdventureToken } from '@/exploration/Phase5AdventureModule';
import { Phase6WorldToken } from '@/expansion/Phase6WorldModule';
import { Phase7SiegeToken } from '@/expansion/Phase7SiegeModule';
import { ScienceProgressToken } from '@/science/ScienceProgressModule';
import type { PanelEnv } from '@/science/ui/kit';
import { renderTechTree } from '@/science/ui/techTreePanel';
import { renderInventions, renderLab, renderNotes } from '@/science/ui/labPanel';
import { renderIndustry } from '@/science/ui/industryPanel';

type Tab = 'character' | 'inventory' | 'craft' | 'research' | 'build' | 'blocks' | 'journal' | 'map' | 'villagers' | 'events' | 'civilization' | 'climate' | 'stockpile' | 'techtree' | 'lab' | 'inventions' | 'notes' | 'industry';
declare module '@/shared/events' {
  interface GameEvents { 'ui:openPanel': { tab: Tab } }
}
const TABS: Array<{ id: Tab; label: string; key: string }> = [
  { id: 'character', label: 'Character', key: 'TOUCH' },
  { id: 'inventory', label: 'Inventory', key: 'I' }, { id: 'craft', label: 'Crafting', key: 'C' },
  { id: 'research', label: 'Research', key: 'T' }, { id: 'build', label: 'Structures', key: 'B' },
  { id: 'blocks', label: 'Block build', key: 'G' }, { id: 'journal', label: 'Journal', key: 'J' },
  { id: 'map', label: 'Expeditions', key: 'M' }, { id: 'villagers', label: 'People', key: 'L' },
  { id: 'events', label: 'Events', key: 'N' }, { id: 'civilization', label: 'Civilization', key: 'O' },
  { id: 'climate', label: 'Climate', key: 'H' }, { id: 'stockpile', label: 'Stockpile', key: 'K' },
  // Science and industry (Claude 4). Letter keys are all taken, so these use bracket and semicolon keys.
  { id: 'techtree', label: 'Tech Tree', key: '[' }, { id: 'lab', label: 'Lab', key: ']' },
  { id: 'inventions', label: 'Inventions', key: '–' }, { id: 'notes', label: 'Research Journal', key: '–' },
  { id: 'industry', label: 'Industry', key: ';' },
];
const SCIENCE_TABS: ReadonlySet<Tab> = new Set<Tab>(['techtree', 'lab', 'inventions', 'notes', 'industry']);
const LIVE_SCIENCE_TABS: ReadonlySet<Tab> = new Set<Tab>(['techtree', 'industry']);
const JOBS: JobId[] = ['unemployed', 'gatherer', 'farmer', 'builder', 'healer', 'merchant', 'hunter', 'herder'];
const BLOCKS: VoxelKind[] = ['wood', 'stone', 'brick', 'glass', 'metal'];

/** Player-facing control surface for the progression, simulation and building systems. */
export class FrontierGamePanelsModule implements GameModule {
  readonly id = 'frontier-panels';
  readonly dependsOn = ['gameplay', 'civilization', 'frontier-build', 'frontier-events', 'science-progress', 'exploration', 'phase5-adventure', 'phase6-world', 'phase7-siege', 'ui', 'input', 'player', 'game'] as const;
  readonly optional = true;
  private liveTimer = 0;
  private ctx!: GameContext;
  private overlay!: HTMLDivElement;
  private content!: HTMLDivElement;
  private active: Tab = 'inventory';
  private opened = false;
  private invFilter: 'all' | 'tool' | 'clothing' | 'food' | 'medicine' | 'material' = 'all';
  private craftQuery = '';
  private craftCategory = 'all';
  /** Two-step discard: the item id armed for confirmation (auto-disarms). */
  private discardArmed: string | null = null;
  private discardTimer: number | undefined;
  /** A letter pressed while the panel is open. Game input is off then, so the tab hotkeys are read here. */
  private panelKey: string | null = null;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const root = ctx.services.get(Tokens.Ui).root;
    this.overlay = document.createElement('div');
    this.overlay.className = 'ew-frontier-overlay';
    this.overlay.style.cssText = 'position:absolute;inset:5% 4%;z-index:30;display:none;flex-direction:column;min-height:0;pointer-events:auto;background:rgba(12,17,20,.96);border:1px solid rgba(255,174,102,.55);border-radius:16px;box-shadow:0 18px 60px #000b;overflow:hidden;color:#f5eee4;backdrop-filter:blur(12px)';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid #ffffff22;background:linear-gradient(90deg,#422719,#172b2c)';
    const title = document.createElement('strong'); title.textContent = 'EMBERWAKE · FRONTIER CONTROL'; title.style.cssText = 'letter-spacing:.12em;font-size:13px;color:#ffbe88';
    const close = this.button('Close  ×', () => this.close());
    close.style.minWidth = 'auto'; close.style.padding = '7px 14px';
    head.append(title, close);
    const nav = document.createElement('div');
    nav.style.cssText = 'display:flex;gap:6px;overflow:auto;padding:10px 12px;border-bottom:1px solid #ffffff1a';
    for (const t of TABS) {
      const b = this.button(`${t.label} [${t.key}]`, () => this.show(t.id));
      b.style.minWidth = 'auto'; b.style.padding = '8px 12px'; b.style.fontSize = '12px'; b.dataset.tab = t.id;
      nav.appendChild(b);
    }
    this.content = document.createElement('div');
    this.content.style.cssText = 'padding:14px 18px 22px;overflow:auto;flex:1 1 auto;min-height:0;box-sizing:border-box;-webkit-overflow-scrolling:touch';
    this.overlay.append(head, nav, this.content);
    root.appendChild(this.overlay);
    window.addEventListener('keydown', (e) => {
      if (!this.opened || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input,select,textarea')) return;
      this.panelKey = e.code;
    });
    ctx.events.on('ui:openPanel', ({ tab }) => { if (ctx.services.get(Tokens.Game).phase === 'playing') this.show(tab); });
  }

  update(frame: FrameInfo): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    const input = this.ctx.services.get(Tokens.Input);
    const code = this.panelKey; this.panelKey = null;
    const hot = this.opened ? TABS.find((t) => code === `Key${t.key}`) : undefined;
    if (hot) {
      if (hot.id === this.active) { this.close(); return; }
      this.show(hot.id);
    }
    const keys: Record<string, Tab> = { inventory: 'inventory', crafting: 'craft', research: 'research', journal: 'journal', map: 'map', build: 'build', blocks: 'blocks', adventure: 'events', villagers: 'villagers' };
    for (const [action, tab] of Object.entries(keys)) if (input.wasPressed(action)) this.show(tab);
    if (input.wasPressed('civilization')) this.show('civilization');
    if (input.wasPressed('climate')) this.show('climate');
    if (input.wasPressed('stockpile')) this.show('stockpile');
    if (input.wasPressed('frontierPanel')) this.show('inventory');
    for (const [action, tab] of [['techtree', 'techtree'], ['lab', 'lab'], ['industry', 'industry']] as const) if (input.wasPressed(action)) this.show(tab);

    // Science panels with live numbers refresh gently, never while the player is typing or choosing from a list.
    if (this.opened && LIVE_SCIENCE_TABS.has(this.active)) {
      this.liveTimer += frame.realDt;
      const focus = document.activeElement;
      const editing = focus instanceof HTMLSelectElement || focus instanceof HTMLTextAreaElement || focus instanceof HTMLInputElement;
      if (this.liveTimer >= 1.5 && !editing) { this.liveTimer = 0; this.render(); }
    }

    // Keep the open expedition panel's live siege readout current without rebuilding
    // the DOM or stealing focus from buttons and selectors.
    if (this.opened && this.active === 'map') {
      const siege = this.ctx.services.get(Phase7SiegeToken).getSnapshot();
      const intermission = siege.phase === 'intermission' ? ` · next wave in ${Math.ceil(siege.intermissionRemaining)}s` : '';
      const status = siege.phase === 'idle'
        ? 'No active siege.'
        : `${siege.phase.toUpperCase()} · wave ${siege.wave}/${siege.wavesTotal} · ${siege.enemies.length} attackers${intermission} · core integrity ${siege.integrity}% · ${siege.defeated} repelled`;
      const statusNode = this.content.querySelector<HTMLElement>('[data-live-key="siege-status"]');
      if (statusNode) statusNode.textContent = status;
      const fieldNode = this.content.querySelector<HTMLElement>('[data-live-key="siege-field"]');
      if (fieldNode) fieldNode.textContent = siege.enemies.map((enemy) => `${enemy.kind} ${Math.ceil(enemy.health)}/${enemy.maxHealth}`).join(' · ') || 'Wave cleared; next force preparing.';
    }
  }

  private show(tab: Tab): void {
    if (!this.opened) {
      this.opened = true;
      this.overlay.style.display = 'flex';
      this.ctx.services.get(Tokens.Input).setGameplayEnabled(false);
      this.ctx.services.get(Tokens.Player).lockControls('frontier-panels');
    }
    this.active = tab;
    for (const el of Array.from(this.overlay.querySelectorAll<HTMLButtonElement>('[data-tab]'))) {
      const selected = el.dataset.tab === tab;
      el.style.background = selected ? 'rgba(255,163,90,.4)' : 'rgba(255,255,255,.05)';
      el.style.borderColor = selected ? '#ffb477' : '#ffffff33';
      if (selected) el.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
    }
    this.render();
  }

  private close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.overlay.style.display = 'none';
    this.ctx.services.get(Tokens.Player).unlockControls('frontier-panels');
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(true);
  }

  private render(): void {
    const scroll = this.content.scrollTop;
    this.content.replaceChildren();
    const api = this.ctx.services.get(GameplayApiToken);
    const player = this.ctx.services.get(Tokens.Player);
    const world = this.ctx.services.get(CivilizationWorldToken) as WorldSystem;
    const section = (heading: string, description?: string): HTMLElement => {
      const wrap = document.createElement('section'); wrap.style.cssText = 'margin:0 0 18px';
      const h = document.createElement('h2'); h.textContent = heading; h.style.cssText = 'margin:0 0 7px;font-size:19px;color:#ffd0a5'; wrap.appendChild(h);
      if (description) { const p = document.createElement('p'); p.textContent = description; p.style.cssText = 'margin:0 0 12px;opacity:.72;font-size:13px'; wrap.appendChild(p); }
      this.content.appendChild(wrap); return wrap;
    };
    const card = (parent: HTMLElement, title: string, body: string, action?: { label: string; run: () => void; disabled?: boolean }, liveKey?: string): void => {
      const el = document.createElement('article'); el.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:7px 0;padding:11px 13px;border:1px solid #ffffff22;border-radius:10px;background:#ffffff08';
      const info = document.createElement('div'); const strong = document.createElement('strong'); strong.textContent = title; strong.style.cssText = 'display:block;font-size:14px';
      const small = document.createElement('small'); small.textContent = body; if (liveKey) small.dataset.liveKey = liveKey; small.style.cssText = 'display:block;opacity:.72;line-height:1.5;margin-top:3px'; info.append(strong, small); el.appendChild(info);
      if (action) { const b = this.button(action.label, action.run); b.disabled = action.disabled ?? false; b.style.minWidth = 'auto'; b.style.padding = '8px 12px'; b.style.fontSize = '12px'; el.appendChild(b); }
      parent.appendChild(el);
    };
    const notify = (message: string, ok = false): void => this.ctx.events.emit('ui:toast', { message, kind: ok ? 'success' : 'warning' });
    const multiCard = (parent: HTMLElement, title: string, body: string, actions: { label: string; run: () => void; disabled?: boolean }[]): void => {
      card(parent, title, body);
      const el = parent.lastElementChild as HTMLElement | null;
      for (const a of actions) { const b = this.button(a.label, a.run); b.disabled = a.disabled ?? false; b.style.minWidth = 'auto'; b.style.padding = '8px 12px'; b.style.fontSize = '12px'; el?.appendChild(b); }
    };

    if (SCIENCE_TABS.has(this.active)) {
      const env: PanelEnv = {
        host: this.content, api, hub: this.ctx.services.get(ScienceProgressToken), rerender: () => this.render(), notify,
        stock: this.ctx.services.get(SettlementStockpileToken), playerPosition: () => ({ x: player.position.x, y: player.position.y, z: player.position.z }),
        go: (tab) => this.show(tab as Tab),
      };
      switch (this.active) {
        case 'techtree': renderTechTree(env); break;
        case 'lab': renderLab(env); break;
        case 'inventions': renderInventions(env); break;
        case 'notes': renderNotes(env); break;
        default: renderIndustry(env);
      }
      this.content.scrollTop = scroll;
      return;
    }

    switch (this.active) {
      case 'character': {
        const root = section('Survivor appearance', 'Customize the active survivor. Choices are saved locally on this device and also update the in-world avatar.');
        const storage = (() => { try { return window.localStorage; } catch { return null; } })();
        const select = (label: string, key: string, options: Array<[string, string]>, changed: (value: string) => void): void => {
          const wrap = document.createElement('label'); wrap.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0;padding:9px 12px;background:#ffffff0a;border-radius:8px';
          const text = document.createElement('span'); text.textContent = label;
          const input = document.createElement('select'); input.style.cssText = 'max-width:55%;background:#1d282a;color:white;border:1px solid #ffffff40;padding:8px;border-radius:7px';
          for (const [value, name] of options) input.add(new Option(name, value));
          const saved = storage?.getItem(key); if (saved && options.some(([value]) => value === saved)) input.value = saved;
          input.addEventListener('change', () => { try { storage?.setItem(key, input.value); } catch { /* appearance remains active for this session */ } changed(input.value); });
          wrap.append(text, input); root.append(wrap);
        };
        select('Face preset', 'emberwake.look.facePreset', [['classic', 'Classic'], ['round', 'Round'], ['angular', 'Angular']], (value) => this.ctx.events.emit('player:facePresetChanged', { facePreset: value as 'classic' | 'round' | 'angular' }));
        select('Hair style', 'emberwake.look.hairStyle', [['short', 'Short'], ['swept', 'Swept'], ['tied', 'Tied back'], ['curly', 'Curly'], ['long', 'Long']], (value) => this.ctx.events.emit('player:styleChanged', { hairStyle: value as 'short' | 'swept' | 'tied' | 'curly' | 'long', accessory: (storage?.getItem('emberwake.look.accessory') ?? 'none') as 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio' }));
        select('Wearable equipment', 'emberwake.look.accessory', [['none', 'None'], ['goggles', 'Goggles'], ['headband', 'Headband'], ['scarf', 'Scarf'], ['respirator', 'Dust respirator'], ['helmet', 'Scout helmet'], ['pauldron', 'Armoured shoulder'], ['radio', 'Field radio']], (value) => this.ctx.events.emit('player:styleChanged', { hairStyle: (storage?.getItem('emberwake.look.hairStyle') ?? 'short') as 'short' | 'swept' | 'tied' | 'curly' | 'long', accessory: value as 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio' }));
        select('Outfit colour', 'emberwake.profile.outfit', [['0x46534d', 'Moss'], ['0x765044', 'Rust'], ['0x46576f', 'Slate'], ['0x6b5944', 'Sand'], ['0x344b52', 'Ocean'], ['0x6b3940', 'Ember']], (value) => this.ctx.events.emit('player:outfitChanged', { color: Number(value) }));
        for (const [label, key] of [['Skin tone', 'skin'], ['Hair colour', 'hair']] as const) {
          select(label, `emberwake.look.${key}`, (key === 'skin' ? [['0xb98262', 'Warm'], ['0xdcae8c', 'Light'], ['0x6e4632', 'Deep']] : [['0x211d1a', 'Black'], ['0x5a3a22', 'Brown'], ['0xb8924f', 'Blond'], ['0x8a8a86', 'Grey']]) as Array<[string, string]>, (value) => {
            const skin = Number(storage?.getItem('emberwake.look.skin') ?? '0xb98262'); const hair = Number(storage?.getItem('emberwake.look.hair') ?? '0x211d1a');
            this.ctx.events.emit('player:appearanceChanged', { skin: key === 'skin' ? Number(value) : skin, hair: key === 'hair' ? Number(value) : hair });
          });
        }
        break;
      }
      case 'inventory': {
        const root = section('Field inventory', `${api.inventory.getSlots().filter(Boolean).length}/${api.inventory.slotCount} occupied slots · ${api.inventory.slotCount} total slots`);
        for (const effect of api.getSurvivalStatus()) card(root, effect.severity === 'danger' ? 'Danger' : effect.severity === 'warning' ? 'Warning' : 'Status', effect.text);
        const worn = api.equipment.getEquipped();
        for (const slot of ['head', 'body', 'feet'] as const) {
          const wornId = worn[slot];
          if (!wornId) continue;
          const wear = api.items.get(wornId).wear;
          card(root, `Worn (${slot}): ${api.items.get(wornId).name}`, `+${wear?.warmthC ?? 0} °C insulation in the cold${wear?.rainproof ? ' · keeps rain off' : ''}`, {
            label: 'Take off', run: () => { const r = api.equipment.unequip(slot); notify(r.ok ? 'Clothing removed.' : `Cannot remove: ${r.reason.replace(/_/g, ' ')}.`, r.ok); this.render(); },
          });
        }
        const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin:8px 0';
        const filters: [typeof this.invFilter, string][] = [['all', 'All'], ['tool', 'Tools'], ['clothing', 'Clothing'], ['food', 'Food'], ['medicine', 'Medicine'], ['material', 'Materials']];
        for (const [key, label] of filters) {
          const b = this.button(label, () => { this.invFilter = key; this.render(); });
          b.style.minWidth = 'auto'; b.style.padding = '6px 10px'; b.setAttribute('aria-pressed', String(this.invFilter === key));
          if (this.invFilter === key) b.style.background = 'rgba(255,163,90,.4)';
          bar.appendChild(b);
        }
        const sortBtn = this.button('Sort backpack', () => { api.inventory.sort(); notify('Backpack sorted.', true); this.render(); });
        sortBtn.style.minWidth = 'auto'; sortBtn.style.padding = '6px 10px'; bar.appendChild(sortBtn);
        root.appendChild(bar);
        const nearbyStorage = api.getNearbyStorage();
        for (const st of nearbyStorage) {
          const storage = api.construction.getStorage(st.id);
          card(root, `${st.name} (nearby) · ${st.used}/${st.slots} slots used`, 'Deposit from your backpack or withdraw below. Transfers are validated on the session host in co-op.');
          const carried = new Map<string, number>();
          for (const stack of api.inventory.getSlots()) if (stack && !api.items.get(stack.itemId).wear) carried.set(stack.itemId, (carried.get(stack.itemId) ?? 0) + stack.count);
          for (const [itemId, count] of carried) {
            card(root, `Store ${api.items.get(itemId).name} × ${count}`, 'Moves the whole carried amount into this storage.', { label: 'Deposit all', run: () => { const r = api.transferToStorage(st.id, itemId, count); notify(r.ok ? `${api.items.get(itemId).name} stored.` : `Cannot store: ${r.reason.replace(/_/g, ' ')}.`, r.ok); this.render(); } });
          }
          const stored = new Map<string, number>();
          for (const stack of storage?.getSlots() ?? []) if (stack) stored.set(stack.itemId, (stored.get(stack.itemId) ?? 0) + stack.count);
          for (const [itemId, count] of stored) {
            card(root, `In storage: ${api.items.get(itemId).name} × ${count}`, 'Take items back into your backpack.', { label: 'Withdraw all', run: () => { const r = api.takeFromStorage(st.id, itemId, count); notify(r.ok ? `${api.items.get(itemId).name} withdrawn.` : `Cannot withdraw: ${r.reason.replace(/_/g, ' ')}.`, r.ok); this.render(); } });
          }
        }
        api.inventory.getSlots().forEach((stack, index) => {
          if (!stack) return;
          const def = api.items.get(stack.itemId);
          if (this.invFilter !== 'all' && def.category !== this.invFilter && !(this.invFilter === 'material' && (def.category === 'resource' || def.category === 'material'))) return;
          const wearInfo = def.wear ? ` · ${def.wear.slot} +${def.wear.warmthC} °C${def.wear.rainproof ? ' · rain-proof' : ''}` : '';
          const maxDur = def.tool?.durability;
          const durInfo = stack.durability !== undefined ? ` · durability ${Math.max(0, stack.durability)}${maxDur ? `/${maxDur} (${Math.round((Math.max(0, stack.durability) / maxDur) * 100)}%)` : ''}` : '';
          const eff = def.consumable;
          const useInfo = eff ? ` · restores${eff.hunger ? ` hunger +${eff.hunger}` : ''}${eff.thirst ? ` thirst +${eff.thirst}` : ''}${eff.health ? ` health +${eff.health}` : ''}${eff.cureSickness ? ' · cures sickness' : ''}${eff.sicknessSeconds ? ' · RISK: causes sickness (cook it first)' : ''}` : '';
          const actions: { label: string; run: () => void }[] = [];
          if (def.wear) actions.push({ label: 'Wear', run: () => { const r = api.equipment.equip(def.id); notify(r.ok ? `${def.name} equipped.` : `Cannot wear: ${r.reason.replace(/_/g, ' ')}.`, r.ok); this.render(); } });
          if (eff) actions.push({ label: 'Use', run: () => { const r = api.consume(def.id); notify(r.ok ? `${def.name} used.` : `Cannot use: ${r.reason.replace(/_/g, ' ')}.`, r.ok); this.render(); } });
          if (stack.count > 1) actions.push({ label: 'Split half', run: () => { const ok = api.inventory.splitStack(index, Math.floor(stack.count / 2)); notify(ok ? 'Stack split.' : 'No free slot to split into.', ok); this.render(); } });
          const key = `${index}:${def.id}`;
          const armed = this.discardArmed === key;
          actions.push({ label: armed ? `Confirm discard ×${stack.count}` : 'Discard', run: () => {
            if (!armed) {
              this.discardArmed = key;
              window.clearTimeout(this.discardTimer);
              this.discardTimer = window.setTimeout(() => { this.discardArmed = null; if (this.opened) this.render(); }, 4000);
              notify(`Press Confirm to permanently destroy ${stack.count} × ${def.name}.`);
            } else {
              window.clearTimeout(this.discardTimer);
              this.discardArmed = null;
              const r = api.discardItem(def.id, stack.count);
              notify(r.ok ? `${def.name} discarded.` : `Cannot discard: ${r.reason.replace(/_/g, ' ')}.`, r.ok);
            }
            this.render();
          } });
          multiCard(root, `${def.name} × ${stack.count}`, `Slot ${index + 1}${durInfo}${wearInfo}${useInfo}`, actions);
        });
        if (root.childElementCount === 0) card(root, 'Pack is empty', 'Gather branches, stone and fibre to begin your first tools.');
        break;
      }
      case 'craft': {
        const root = section('Workshop queue', 'Recipes are unlocked by research. Crafting checks nearby stations and consumes ingredients when queued; cancelling a queued craft refunds its ingredients.');
        const recipes = api.crafting.listUnlockedRecipes();
        const cat = (r: (typeof recipes)[number]): string => api.items.get(r.outputs[0]?.itemId ?? '').category;
        const cats = ['all', ...Array.from(new Set(recipes.map(cat))).sort()];
        const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;align-items:center';
        const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Search recipes…'; search.value = this.craftQuery;
        search.setAttribute('aria-label', 'Search recipes'); search.style.cssText = 'min-height:34px;padding:6px 10px;border-radius:8px;border:1px solid #ffffff44;background:#0006;color:inherit;font-size:13px';
        search.addEventListener('change', () => { this.craftQuery = search.value.trim().toLowerCase(); this.render(); });
        bar.appendChild(search);
        for (const c of cats) {
          const b = this.button(c === 'all' ? 'All' : c[0]!.toUpperCase() + c.slice(1), () => { this.craftCategory = c; this.render(); });
          b.style.minWidth = 'auto'; b.style.padding = '6px 10px'; b.setAttribute('aria-pressed', String(this.craftCategory === c));
          if (this.craftCategory === c) b.style.background = 'rgba(255,163,90,.4)';
          bar.appendChild(b);
        }
        root.appendChild(bar);
        const shown = recipes.filter((r) => (this.craftCategory === 'all' || cat(r) === this.craftCategory)
          && (!this.craftQuery || r.name.toLowerCase().includes(this.craftQuery) || r.inputs.some((i) => api.items.get(i.itemId).name.toLowerCase().includes(this.craftQuery)) || r.outputs.some((o) => api.items.get(o.itemId).name.toLowerCase().includes(this.craftQuery))));
        if (shown.length === 0) card(root, 'No matching recipes', 'Clear the search, pick another category, or research more technologies to unlock recipes.');
        for (const recipe of shown) {
          const check = api.crafting.canCraft(recipe.id);
          const inputs = recipe.inputs.map((s) => `${api.items.get(s.itemId).name} ×${s.count}`).join(', ');
          const outputs = recipe.outputs.map((s) => `${api.items.get(s.itemId).name} ×${s.count}`).join(', ');
          const process = recipe.process ? ` Process: ${recipe.process.method} Stages: ${recipe.process.stages.join(' → ')}${recipe.process.temperatureC ? ` · ${recipe.process.temperatureC.min}–${recipe.process.temperatureC.max} °C` : ''}` : '';
          card(root, recipe.name, `${inputs} → ${outputs} · ${recipe.station} · ${recipe.craftSeconds}s.${process}`, { label: check.ok ? 'Queue craft' : check.reason.replace(/_/g, ' '), disabled: !check.ok, run: () => { const result = api.crafting.enqueue(recipe.id); notify(result.ok ? `${recipe.name} added to the queue.` : `Cannot craft: ${result.reason.replace(/_/g, ' ')}.`, result.ok); this.render(); } });
        }
        for (const q of api.crafting.getQueue()) {
          card(root, `Queued: ${api.crafting.getRecipe(q.recipeId)?.name ?? q.recipeId}`, `${q.remaining.toFixed(1)}s remaining`, { label: 'Cancel & refund', run: () => { const ok = api.crafting.cancel(q.id); notify(ok ? 'Craft cancelled; ingredients refunded.' : 'Only the session host can cancel queued crafts.', ok); this.render(); } });
        }
        break;
      }
      case 'research': {
        const root = section(`Research · ${api.science.getCurrentEra()} era`, `${api.science.getKnowledge().toFixed(1)} knowledge · ${api.science.getCompletedTechs().length}/${api.science.listTechs().length} discoveries completed`);
        card(root, 'Technology Tree', 'See every age, prerequisite, unlock and effect in the interactive tree.', { label: 'Open tree', run: () => this.show('techtree') });
        const active = api.science.getActiveResearch();
        if (active) card(root, `Researching: ${api.science.getTech(active.techId)?.name ?? active.techId}`, `${active.remaining.toFixed(1)} seconds remaining`);
        for (const tech of api.science.listTechs()) {
          const done = api.science.isResearched(tech.id);
          const check = api.science.canResearch(tech.id);
          const costs = tech.itemCost?.map((c) => `${c.itemId} ×${c.count}`).join(', ') ?? 'no material cost';
          card(root, `${done ? '✓ ' : ''}${tech.name}`, `${tech.description} · ${tech.knowledgeCost} knowledge · ${costs} · ${tech.researchSeconds}s`, { label: done ? 'Completed' : check.ok ? 'Start research' : check.reason.replace(/_/g, ' '), disabled: done || !check.ok, run: () => { const result = api.science.startResearch(tech.id); notify(result.ok ? `${tech.name} research started.` : `Research blocked: ${result.reason.replace(/_/g, ' ')}.`, result.ok); this.render(); } });
        }
        const experiments = api.science.listExperiments();
        const experimentRoot = section('Field experiments', 'Run controlled observations at the required station. Materials are consumed only when the experiment can proceed; first discoveries award full knowledge, repeats award reduced knowledge.');
        for (const experiment of experiments) {
          const runs = api.science.getExperimentRuns(experiment.id);
          const inputs = experiment.inputs.map((item) => `${api.items.get(item.itemId).name} ×${item.count}`).join(', ');
          const gate = experiment.requiredTech && !api.science.isResearched(experiment.requiredTech) ? `Locked by ${experiment.requiredTech}` : `${experiment.station} station · ${inputs}`;
          card(experimentRoot, `${experiment.name} · ${runs} trial${runs === 1 ? '' : 's'}`, `${experiment.description} Protocol: ${experiment.procedure} Expected observation: ${experiment.expectedObservation} Interpretation: ${experiment.conclusion} Requirement: ${gate}`, { label: 'Run experiment', disabled: Boolean(experiment.requiredTech && !api.science.isResearched(experiment.requiredTech)), run: () => { const result = api.science.runExperiment(experiment.id); notify(result.ok ? `${experiment.name}: ${result.knowledge.toFixed(1)} knowledge earned${result.firstTime ? ' · new discovery' : ' · repeat trial'}.` : `Experiment blocked: ${result.reason.replace(/_/g, ' ')}.`, result.ok); this.render(); } });
        }
        break;
      }
      case 'build': {
        const root = section('Settlement architecture', 'Choose a blueprint, place a construction site ahead of you, then approach it and press E to contribute building work.');
        for (const bp of api.construction.listUnlockedBlueprints()) {
          const cost = bp.cost.map((c) => `${api.items.get(c.itemId).name} ×${c.count}`).join(', ');
          const canPay = api.inventory.hasAll(bp.cost);
          card(root, bp.name, `${bp.era} · ${cost} · ${bp.buildWork} work · ${bp.footprint.w}×${bp.footprint.d}`, { label: canPay ? 'Place site' : 'Missing materials', disabled: !canPay, run: () => {
            const x = player.position.x - Math.sin(player.lookYaw) * 8;
            const z = player.position.z - Math.cos(player.lookYaw) * 8;
            const result = api.construction.place(bp.id, x, z, player.lookYaw, api.inventory);
            notify(result.ok ? `${bp.name} construction site placed.` : `Placement failed: ${result.reason.replace(/_/g, ' ')}.`, result.ok); this.render();
          } });
        }
        // E on a dwelling rests, so upgrades are offered here for finished structures within reach.
        for (const site of api.construction.getStructuresNear(player.position, 8)) {
          const target = site.complete ? api.construction.getUpgradeTarget(site.id) : null;
          if (!target) continue;
          const from = api.construction.getBlueprint(site.blueprintId)!;
          const cost = api.construction.upgradeCost(site.id) ?? [];
          const unlocked = api.construction.listUnlockedBlueprints().some((b) => b.id === target.id);
          const damaged = site.hp < from.maxHp;
          // The bigger building needs its own room: say so here instead of refusing after the click.
          const room = api.construction.validatePlacement(target.id, site.position.x, site.position.z, site.rotationY, site.id);
          const noRoom = room === 'too_steep' ? 'Ground too uneven' : room && room !== 'locked' && room !== 'structure_limit' ? 'No room here' : null;
          const blocked = !unlocked ? 'Research needed' : damaged ? 'Repair first' : noRoom ? noRoom : !api.inventory.hasAll(cost) ? 'Missing materials' : null;
          card(root, `Upgrade ${from.name} → ${target.name}`, cost.map((c) => `${api.items.get(c.itemId).name} ×${c.count}`).join(', '), { label: blocked ?? 'Upgrade', disabled: blocked !== null, run: () => {
            const result = api.construction.upgrade(site.id, api.inventory);
            notify(result.ok ? `Upgraded to ${target.name}.` : `Cannot upgrade: ${result.reason.replace(/_/g, ' ')}.`, result.ok); this.render();
          } });
        }
        const current = api.settlement.getLevelName(); const next = api.settlement.getNextLevelProgress();
        card(root, `Current settlement: ${current}`, next ? `Next: ${next.name} · ${next.requirements.filter((r) => r.met).length}/${next.requirements.length} requirements met` : 'The highest settlement level has been reached.');
        break;
      }
      case 'blocks': {
        const service = this.ctx.services.get(FrontierBuildToken);
        const root = section('Voxel construction', `Grid-snapped building · ${service.blockCount}/600 blocks placed · Each block consumes a real inventory material.`);
        for (const kind of BLOCKS) card(root, `Select ${kind}`, `Material: ${kind === 'wood' ? 'wood' : kind === 'stone' ? 'stone' : kind === 'brick' ? 'fired_brick' : kind === 'glass' ? 'glass' : 'iron_ingot'}`, { label: service.selected === kind ? 'Selected' : 'Select', disabled: service.selected === kind, run: () => { service.select(kind); this.render(); } });
        card(root, 'Place block', 'Place one block on the ground in front of you.', { label: 'Place', run: () => { const r = service.place(false); notify(r.ok ? 'Block placed.' : r.reason ?? 'Could not place block.', r.ok); this.render(); } });
        card(root, 'Stack block', 'Place one block on top of the highest block in the current grid column.', { label: 'Stack', run: () => { const r = service.place(true); notify(r.ok ? 'Block stacked.' : r.reason ?? 'Could not stack block.', r.ok); this.render(); } });
        card(root, 'Remove nearest block', 'Returns the material to your inventory.', { label: 'Remove', run: () => { const r = service.removeNearest(); notify(r.ok ? 'Block removed.' : r.reason ?? 'No block found.', r.ok); this.render(); } });
        break;
      }
      case 'journal': {
        const root = section('Field journal and branching quests', 'Accept discoveries, follow objectives and choose how to resolve story encounters.');
        const entries = world.journal();
        for (const q of entries) {
          const progress = q.objectives.map((o) => `${o.done ? '✓' : '○'} ${o.text} (${o.progress}/${o.target})`).join(' · ');
          card(root, `${q.title} · ${q.status}`, `${q.stageText} ${progress}`, q.awaitingChoice && q.choices.length ? undefined : q.status === 'available' ? { label: 'Accept quest', run: () => { const nar = this.ctx.services.tryGet(NarrativeToken); const ok = nar ? nar.acceptQuest(q.id) : world.acceptQuest(q.id); notify(ok ? `Quest ${nar?.router?.active() ? 'requested' : 'accepted'}: ${q.title}.` : 'Quest could not be accepted.', ok); this.render(); } } : undefined);
          if (q.awaitingChoice) for (const choice of q.choices.filter((c) => c.available)) card(root, `Choice: ${choice.text}`, `Branch decision for ${q.title}`, { label: 'Choose', run: () => { const nar = this.ctx.services.tryGet(NarrativeToken); const ok = nar ? nar.chooseQuest(q.id, choice.id) : world.chooseQuest(q.id, choice.id).ok; notify(ok ? `Choice ${nar?.router?.active() ? 'sent to the host' : 'recorded'}: ${choice.text}.` : 'That choice is not available.', ok); this.render(); } });
        }
        if (!entries.length) card(root, 'No quest entries yet', 'Explore nearby terrain, meet people and inspect ancient sites to reveal new tasks.');
        const chronicle = world.chronicle().slice(-8).reverse();
        for (const e of chronicle) card(root, `Chronicle · Day ${e.day}`, e.text);
        break;
      }
      case 'map': {
        const root = section('Expedition map', 'Travel only to discovered archaeological sites. Unvisited places remain unknown until exploration reveals them.');
        for (const site of world.siteViews().filter((s) => s.discovered)) card(root, site.name, `${site.kind} · ${site.region} · ${site.position.x.toFixed(0)}, ${site.position.z.toFixed(0)}`, { label: 'Travel', run: () => { player.teleportTo(site.position.x, site.position.z); this.close(); notify(`Expedition arrival: ${site.name}.`, true); } });
        if (!root.childElementCount) card(root, 'No sites mapped', 'Explore the world to discover landmarks and add them to your map.');

        const expedition = this.ctx.services.get(ExpeditionToken);
        const ship = expedition.getShip();
        const sea = section('Ocean expedition · Shipyard', `Weather ${expedition.getWeather()} · ${ship.crew.length}/5 crew · ${ship.atSea ? 'Underway' : 'Anchored'} · ${expedition.listIslands().filter((i) => i.discovered).length}/18 islands charted`);
        const cargoItems = ['hardwood', 'resin', 'plant_fiber', 'obsidian', 'sulfur', 'copper_ore', 'basalt', 'berries', 'clay', 'wild_flax', 'reed', 'medicinal_herbs', 'fish', 'silica_sand', 'salt', 'cactus_fiber', 'stone', 'iron_ore'];
        for (const item of cargoItems) {
          const count = api.inventory.count(item);
          if (count > 0) card(sea, `Load ${item} ×${count}`, 'Move this material from your backpack into ship cargo.', { label: 'Load', run: () => { api.inventory.remove(item, count); expedition.addMaterials(item, count); notify(`${item} loaded into ship cargo.`, true); this.render(); } });
        }
        for (const part of Object.keys(SHIP_PARTS) as ShipPart[]) {
          const def = SHIP_PARTS[part];
          const cost = Object.entries(def.materials).map(([item, qty]) => `${item} ×${qty}`).join(' · ');
          card(sea, `${def.label} · ${ship.parts[part] === undefined ? 'Not installed' : `${ship.parts[part]} durability`}`, cost, { label: 'Build part', disabled: ship.atSea || ship.parts[part] !== undefined, run: () => { const result = expedition.buildPart(part); notify(result.ok ? `${def.label} installed.` : result.reason ?? 'Ship part unavailable.', result.ok); this.render(); } });
        }
        card(sea, `Ship cargo · ${Object.values(ship.cargo).reduce((a, b) => a + b, 0)} items`, Object.entries(ship.cargo).map(([k, v]) => `${k} ×${v}`).join(' · ') || 'Cargo hold is empty.');
        card(sea, 'Recruit crew', ship.crew.map((c) => `${c.name} (${c.role}, skill ${c.skill})`).join(' · ') || 'No crew recruited yet.', { label: 'Recruit', disabled: ship.atSea || ship.crew.length >= 5, run: () => { const name = window.prompt('Crew member name'); if (!name) return; const roleText = window.prompt('Role: navigator, sailor, carpenter, cook, lookout', 'sailor') ?? 'sailor'; const role = (['navigator', 'sailor', 'carpenter', 'cook', 'lookout'] as string[]).includes(roleText) ? roleText as CrewRole : 'sailor'; const result = expedition.recruit(name, role); notify(result.ok ? `${name} joined as ${role}.` : result.reason ?? 'Recruitment failed.', result.ok); this.render(); } });
        if (ship.atSea) {
          const target = expedition.getIsland(ship.destinationId ?? '');
          card(sea, `Sailing to ${target?.name ?? 'unknown waters'}`, 'Voyage advances while the game is running.');
        }
        for (const island of expedition.listIslands()) {
          const state = island.explored ? 'Explored' : island.discovered ? 'Discovered · ready to land' : 'Uncharted';
          card(sea, `${island.discovered ? island.name : 'Uncharted waters'} · ${state}`, `${island.discovered ? island.biome : 'Unknown biome'} · hazard ${(island.hazard * 100).toFixed(0)}% · ${island.resources.join(', ')}`, { label: ship.atSea ? 'Underway' : ship.position.x === island.x && ship.position.z === island.z ? (island.explored ? 'At island' : 'Explore') : 'Set sail', disabled: ship.atSea || Object.keys(ship.parts).length !== 4 || (ship.position.x === island.x && ship.position.z === island.z && island.explored), run: () => {
            if (ship.position.x === island.x && ship.position.z === island.z) { const result = expedition.landAndExplore(island.id); notify(result.ok ? `${island.name} explored.` : result.reason ?? 'Cannot explore.', result.ok); this.render(); return; }
            const result = expedition.beginVoyage(island.id); notify(result.ok ? `Voyage started · estimated ${result.etaSeconds} seconds.` : result.reason ?? 'Voyage unavailable.', result.ok); this.render();
          } });
          if (island.explored) {
            for (const resource of island.resources) card(sea, `Gather ${resource}`, `Collected ${island.depleted[resource] ?? 0}/30 on this island.`, { label: 'Gather 5', disabled: (island.depleted[resource] ?? 0) >= 30, run: () => { const result = expedition.gather(island.id, resource, 5); notify(result.ok ? `${resource} gathered into ship cargo.` : result.reason ?? 'Gathering failed.', result.ok); this.render(); } });
            if (island.treasure) card(sea, 'Ancient cache', island.treasureClaimed ? 'Already recovered.' : 'A small cache is recorded on this island.', { label: 'Claim', disabled: island.treasureClaimed, run: () => { const result = expedition.claimTreasure(island.id); notify(result.ok ? 'Ancient coin recovered.' : result.reason ?? 'No cache available.', result.ok); this.render(); } });
          }
        }
        for (const event of expedition.getSeaEvents().slice(-3).reverse()) card(sea, `Sea event · ${event.kind}`, event.message);

        const phase6 = this.ctx.services.get(Phase6WorldToken);
        const port = phase6.getDockedPort();
        const harbor = section('Harbor and cargo services', port ? `Docked at ${port.name}. Known ship materials can be moved into your backpack; unknown specialty cargo stays aboard.` : 'Sail slowly to a glowing harbor pier to dock. Press E at the shore to board or leave the skiff.');
        if (port) {
          const cargoTotal = Object.values(expedition.getShip().cargo).reduce((sum, qty) => sum + qty, 0);
          card(harbor, port.name, `${cargoTotal} items in ship cargo · transfer available while docked.`, { label: 'Transfer known cargo', disabled: cargoTotal <= 0, run: () => { const result = phase6.transferCargoToBackpack(); notify(`Transferred ${result.moved} items · ${result.skipped} retained in ship cargo.`, result.moved > 0); this.render(); } });
        } else card(harbor, 'No harbor connection', 'Approach a pier at low speed. The skiff docks automatically when close enough.');

        const adventure = this.ctx.services.get(Phase5AdventureToken);
        const creature = adventure.getCreature();
        const boss = section('Giant creature · Weak-point encounter', 'The Tidewarden is an original, non-graphic world guardian. Approach it, wait for its crest to glow, then use R to strike. F performs a short tether pull when close enough.');
        card(boss, `${creature.name} · ${creature.phase}`, `${creature.health}/${creature.maxHealth} vitality · ${creature.defeated ? 'Encounter complete' : 'Weak point ' + (creature.phase === 'exposed' ? 'EXPOSED' : 'protected')}`);
        if (creature.defeated) card(boss, 'Discovery reward', 'Claim the encounter reward once.', { label: 'Claim reward', disabled: creature.rewardClaimed, run: () => { const result = adventure.claimReward(); if (result.ok) expedition.addMaterials('ancient_coin', 2); notify(result.ok ? 'Two ancient coins added to ship cargo.' : result.reason ?? 'Reward unavailable.', result.ok); this.render(); } });
        const siege = this.ctx.services.get(Phase7SiegeToken);
        const siegeState = siege.getSnapshot();
        const siegeRoot = section('Live settlement siege · Three waves', 'Build stone ramparts and fortified gates to absorb attacks. Completed watchtowers fire automatically; spike traps trigger when raiders enter their range. Use R near a raider to defend the settlement.');
        const intermissionText = siegeState.phase === 'intermission' ? ` · next wave in ${Math.ceil(siegeState.intermissionRemaining)}s` : '';
        const siegeText = siegeState.phase === 'idle' ? 'No active siege.' : `${siegeState.phase.toUpperCase()} · wave ${siegeState.wave}/${siegeState.wavesTotal} · ${siegeState.enemies.length} attackers${intermissionText} · core integrity ${siegeState.integrity}% · ${siegeState.defeated} repelled`;
        card(siegeRoot, 'Siege status', siegeText, ['idle', 'defended', 'breached'].includes(siegeState.phase) ? { label: world.snapshot().day < 1 ? 'Available after your first full day' : 'Start three-wave siege', disabled: world.snapshot().day < 1, run: () => { const result = siege.begin(world.snapshot().day, { x: this.ctx.services.get(Tokens.World).spawnPoint.x, z: this.ctx.services.get(Tokens.World).spawnPoint.z }); notify(result.ok ? 'Three siege waves have begun.' : result.reason ?? 'Siege unavailable.', result.ok); this.render(); } } : undefined, 'siege-status');
        if (siegeState.phase === 'assault' || siegeState.phase === 'intermission') {
          card(siegeRoot, `Wave ${siegeState.wave} field report`, siegeState.enemies.map((enemy) => `${enemy.kind} ${Math.ceil(enemy.health)}/${enemy.maxHealth}`).join(' · ') || 'Wave cleared; next force preparing.', undefined, 'siege-field');
        } else if (siegeState.phase === 'defended') card(siegeRoot, 'Settlement secured', 'All three waves were repelled. Structures that survived retain their remaining hit points.');
        else if (siegeState.phase === 'breached') card(siegeRoot, 'Settlement breached', 'Core integrity reached zero. Rebuild defenses and repair damaged structures before the next attack.');
        break;
      }
      case 'villagers': {
        const root = section('Community and work orders', `${world.civ.villagers.population} villagers · ${world.civ.villagers.communityTrust().toFixed(0)} community trust · Assign jobs or return people to automatic allocation.`);
        for (const villager of world.civ.villagers.list()) {
          const needs = `Hunger ${villager.needs.hunger.toFixed(0)} · Rest ${villager.needs.rest.toFixed(0)} · Social ${villager.needs.social.toFixed(0)} · Health ${villager.needs.health.toFixed(0)}`;
          const rootCard = document.createElement('div'); rootCard.style.cssText = 'margin:8px 0;padding:12px;border:1px solid #ffffff24;border-radius:10px;background:#ffffff08';
          const heading = document.createElement('strong'); heading.textContent = `${villager.name} · ${villager.job}`;
          const desc = document.createElement('small'); desc.textContent = `${needs} · skills ${Object.entries(villager.skills).map(([k,v]) => `${k} ${Math.floor(v / 100) + 1}`).join(', ')}`; desc.style.cssText = 'display:block;opacity:.7;margin:4px 0 8px';
          rootCard.append(heading, desc);
          const select = document.createElement('select'); select.style.cssText = 'pointer-events:auto;background:#1d282a;color:white;border:1px solid #ffffff40;padding:7px;border-radius:7px';
          for (const job of JOBS) { const option = document.createElement('option'); option.value = job; option.textContent = job; option.selected = job === villager.job; select.appendChild(option); }
          select.addEventListener('change', () => { const ok = world.civ.villagers.assignJob(villager.id, select.value as JobId); notify(ok ? `${villager.name} is now ${select.value}.` : 'Job assignment failed.', ok); });
          rootCard.appendChild(select); root.appendChild(rootCard);
        }
        if (!world.civ.villagers.population) card(root, 'No settlers yet', 'Complete settlement and story milestones to attract villagers.');
        break;
      }
      case 'events': {
        const service = this.ctx.services.get(FrontierEventToken);
        const root = section('Expedition encounters', 'Scout to trigger a seeded event. Each discovery affects inventory, knowledge, health or the world chronicle.');
        card(root, 'Lead a scouting expedition', 'Costs 12 stamina and can be performed once per world day.', { label: 'Scout', run: () => { const result = service.scout(); notify(result.ok ? `Encounter: ${result.event?.title}.` : result.reason ?? 'No encounter found.', result.ok); this.render(); } });
        for (const e of service.log()) card(root, `Day ${e.day} · ${e.title}`, `${e.description} ${e.rewards.map((r) => `${r.item} ×${r.count}`).join(', ')} · +${e.knowledge} knowledge`);
        if (!service.log().length) card(root, 'No encounters recorded', 'World encounters appear as days pass or when you scout from the Events tab.');
        break;
      }
      case 'civilization': {
        const root = section('Civilization overview', 'Your settlement is one part of a changing world. Population, diplomacy, trade routes and biodiversity influence long-term survival.');
        const snap = world.snapshot();
        card(root, `Day ${snap.day} · ${snap.season} · Year ${snap.year}`, `${snap.population} population · ${snap.communityTrust.toFixed(0)} community trust · tier ${snap.tier}`);
        card(root, `Ecosystem · ${snap.ecosystem.biodiversity} biodiversity`, `${snap.ecosystem.totalAnimals} animals · ${snap.ecosystem.species.filter((s) => s.status === 'endangered').length} endangered · ${snap.ecosystem.species.filter((s) => s.status === 'extinct').length} extinct` );
        for (const tribe of snap.tribes) card(root, tribe.name, `${tribe.status} · affinity ${tribe.affinity} · trust ${tribe.trust} · population ${tribe.population}`);
        const level = api.settlement.getNextLevelProgress();
        if (level) card(root, `Settlement path · ${api.settlement.getLevelName()} → ${level.name}`, level.requirements.map((r) => `${r.met ? '✓' : '○'} ${r.label}`).join(' · '));
        break;
      }
      case 'climate': {
        const climate = this.ctx.services.get(ClimateServiceToken);
        const current = climate.getAt(player.position);
        const rain = current.isRaining ? `${current.rainfallMmPerHour.toFixed(1)} mm/h rainfall` : 'No rainfall';
        const root = section(`Local climate · ${current.weather.toUpperCase()}`, `${current.region.replace(/_/g, ' ')} · ${current.biome.replace(/_/g, ' ')} · ${current.season} · Day ${current.day} ${Math.floor(current.hour).toString().padStart(2, '0')}:00`);
        card(root, `${current.temperatureC.toFixed(1)}°C · ${current.relativeHumidityPct}% humidity`, `${rain} · clouds ${current.cloudCoverPct}% · wind ${current.windSpeedMps.toFixed(1)} m/s from ${current.windDirectionDeg}°`);
        card(root, 'Field moisture conditions', `Soil moisture loss multiplier ${climate.soilMoistureDrainMultiplier(player.position).toFixed(2)}× · rainfall currently ${current.isRaining ? 'replenishes' : 'does not replenish'} farm plots.`);
        for (const forecast of climate.forecast(player.position, 4)) {
          const time = `${forecast.day === current.day ? 'Today' : `Day ${forecast.day}`} ${Math.floor(forecast.hour).toString().padStart(2, '0')}:00`;
          card(root, `${time} · ${forecast.weather}`, `${forecast.temperatureC.toFixed(1)}°C · ${forecast.relativeHumidityPct}% humidity · ${forecast.isRaining ? `${forecast.rainfallMmPerHour.toFixed(1)} mm/h rain` : 'dry interval'} · wind ${forecast.windSpeedMps.toFixed(1)} m/s`);
        }
        break;
      }
      case 'stockpile': {
        const stockpile = this.ctx.services.get(SettlementStockpileToken);
        const entries = stockpile.entries();
        const root = section('Settlement stockpile', 'Community goods are stored separately from your personal backpack. Villagers, trade, diplomacy and settlement events use this store.');
        card(root, 'Community reserves', `Food ${stockpile.count('food')} · Fibre ${stockpile.count('fiber')} · Herbs ${stockpile.count('herbs')} · Wood ${stockpile.count('wood')} · Stone ${stockpile.count('stone')}`);
        card(root, 'Deposit backpack materials', 'Move all non-tool items from your personal inventory into community storage.', { label: 'Deposit items', disabled: !api.inventory.getSlots().some((stack) => stack && api.items.get(stack.itemId).category !== 'tool'), run: () => {
          let moved = 0;
          for (const stack of [...api.inventory.getSlots()]) {
            if (!stack || api.items.get(stack.itemId).category === 'tool') continue;
            if (api.inventory.remove(stack.itemId, stack.count)) {
              stockpile.add(stack.itemId, stack.count);
              moved += stack.count;
            }
          }
          notify(moved ? `${moved} items moved to settlement storage.` : 'No transferable items in your backpack.', moved > 0);
          this.render();
        } });
        for (const entry of entries) {
          const known = api.items.has(entry.item);
          const itemName = known ? api.items.get(entry.item).name : entry.item.replace(/_/g, ' ');
          const transferable = known && api.items.get(entry.item).category !== 'tool';
          const amount = transferable ? Math.min(entry.qty, api.inventory.freeSpaceFor(entry.item), 10) : 0;
          card(root, `${itemName} × ${entry.qty}`, known ? (transferable ? 'Stored item · can be withdrawn to your backpack' : 'Tool storage is not enabled to preserve durability') : 'Abstract community good used by civilization systems', transferable ? { label: amount > 0 ? `Withdraw ${amount}` : 'Backpack full', disabled: amount <= 0, run: () => {
            if (!stockpile.remove(entry.item, amount)) { notify('Stockpile changed; try again.'); return; }
            const remainder = api.inventory.add(entry.item, amount);
            if (remainder > 0) stockpile.add(entry.item, remainder);
            notify(`${amount - remainder} items withdrawn.`, remainder === 0);
            this.render();
          } } : undefined);
        }
        if (!entries.length) card(root, 'Stockpile is empty', 'Assign villagers to gathering or farming, or deposit materials from your backpack to begin community storage.');
        break;
      }
    }
  }

  private button(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
    button.className = 'ew-btn'; button.style.cssText += ';pointer-events:auto;min-width:120px;min-height:' + (matchMedia('(pointer: coarse)').matches ? '44' : '34') + 'px;font-size:12px;padding:7px 10px';
    button.addEventListener('click', run); return button;
  }

  dispose(): void {
    if (this.opened) this.close();
    this.overlay?.remove();
  }
}
