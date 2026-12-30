import { evalCond, type Cond, type WorldQuery } from './conditions';
import type { Bundle } from './goods';
import type { EventPort } from './ports';
import type { RegionPort } from './regions';
import type { RegionId } from './tribes';

// ======================================================================
// LORE — original to EMBERWAKE. The Vael lattice, the Quenching, six fragments.
// ======================================================================
export type LoreCategory = 'history' | 'ruin' | 'tribe' | 'science' | 'nature' | 'mystery';
export interface LoreEntry { id: string; title: string; category: LoreCategory; text: string }

export const LORE: readonly LoreEntry[] = [
  { id: 'vael_age', title: 'The Vael', category: 'history', text: 'Before the ashfall the Vael raised cities along the rivers of Auren and learned to draw warmth from the deep world through lattices of glass and stone.' },
  { id: 'hearthstones', title: 'Hearthstones', category: 'ruin', text: 'Great standing stones anchored the Vael lattice. Each hums faintly when living warmth touches it, as if it remembers being awake.' },
  { id: 'the_quenching', title: 'The Quenching', category: 'history', text: 'Nine hundred winters ago the lattice drank too deeply. The ground cooled, rivers slowed, and ash fell for a generation.' },
  { id: 'scattering', title: 'The Scattering', category: 'history', text: 'The survivors split into six hearth-peoples. Each kept one fragment of what the Vael knew and told no one the rest.' },
  { id: 'emberwake_prophecy', title: 'The Emberwake', category: 'mystery', text: 'Old songs promise that the world will wake when warmth returns to the deep stones. Lately the stones are stirring.' },
  { id: 'rootsong', title: 'The Rootsong', category: 'tribe', text: 'Sylvan chant encodes the Vael planting calendars: a song that tells the soil when to wake.' },
  { id: 'tally_ledgers', title: 'The Tally Ledgers', category: 'tribe', text: 'Rivermark ledgers record every Vael trade, and with them the places where the old cities stood.' },
  { id: 'keystone_creed', title: 'The Keystone Creed', category: 'tribe', text: 'Stoneveil builders hold that a stone must carry more than its own weight, or it is only a rock.' },
  { id: 'remedy_book', title: 'The Remedy Book', category: 'tribe', text: 'Greenhollow keeps a record of the plagues of the Quenching and the herbs that turned them.' },
  { id: 'cinder_key', title: 'The Cinder Key', category: 'tribe', text: 'The Ashenfolk were the Vael lattice-wardens. They still tend the last gate and guard a key none of them has ever turned.' },
  { id: 'starwake_charts', title: 'The Starwake Charts', category: 'tribe', text: 'Windward navigators chart a line of cold stars that runs along the coast, and every star sits on a buried hearthstone.' },
  { id: 'sunken_hall_lore', title: 'The Sunken Hall', category: 'ruin', text: 'When the river fell, murals appeared: people tending glowing glass, and a tower with its roof open to the sky.' },
  { id: 'vault_door', title: 'The Sealed Vault', category: 'ruin', text: 'The vault in the Forgotten Reach opens only to warmth that has been shared: gifts from many hands, not force.' },
  { id: 'lattice_heart', title: 'The Heart of the Lattice', category: 'mystery', text: 'At the vault’s centre lies a stone that is warm to the touch. It could wake the lattice, or let it sleep for good.' },
  { id: 'vael_metals', title: 'Warm Metal', category: 'science', text: 'Vael smiths worked metal without fire, drawing heat along glass threads. Your forges echo the principle, clumsily.' },
  { id: 'lattice_principle', title: 'Heat Without Fire', category: 'science', text: 'The lattice carried warmth the way a river carries water: it needed a source, a channel and a sink. Take too much from the source and the channel runs cold.' },
  { id: 'emberfall_lore', title: 'Emberfall', category: 'mystery', text: 'Some nights ash-lights drift upward over the Reach. The old wardens called it the lattice breathing out.' },
  { id: 'glass_tide_lore', title: 'The Glass Tide', category: 'mystery', text: 'When warmth leaks into the sea the coast glows blue-green and the fish run thick. Windward keeps a feast for it.' },
  { id: 'ember_bear_lore', title: 'Ember Bears', category: 'nature', text: 'Ember bears den beside warm stones. Where the bears vanish, the hearthstones go cold. The Ashenfolk call them kin.' },
  { id: 'silver_stag_lore', title: 'Silver Stags', category: 'nature', text: 'Silver stags graze only where the ground is faintly warm. Sylvan call them lattice-walkers and forbid the hunt.' },
  { id: 'glass_eel_lore', title: 'Glass Eels', category: 'nature', text: 'Glass eels mark clean water in the Mistveil. Greenhollow will not trade a single one.' },
  { id: 'plains_monolith_lore', title: 'The Plains Monolith', category: 'ruin', text: 'A leaning stone in the Sunken Plains carries a map scratched in a hundred hands: six rivers, six peoples, one empty circle.' },
  { id: 'kairo_memory_cairn', title: 'A Scout’s Cairn', category: 'mystery', text: 'Seven stones, stacked by a patient hand, with a scout’s knot scratched into the lowest one. You have made this mark before. You do not remember when.' },
  { id: 'kairo_memory_ring', title: 'The Ring of Sleepers', category: 'mystery', text: 'Stone figures face inward on the plain in a perfect ring, each with one hand lifted toward the centre. Something in the arrangement feels like a memory returning.' },
  { id: 'meridian_bridge', title: 'Lines Between the Stones', category: 'science', text: 'The sleepers stand where the old lattice lines cross the land. Whoever stilled them chose places the lattice already warmed.' },
  { id: 'taven_watch_lore', title: 'The Warden’s Watchtower', category: 'ruin', text: 'A stone tower above the pass, its beacon basin black with old soot. The last log entry reads: “Signal failed. Staying anyway.”' },
  { id: 'drowned_archive_lore', title: 'The Drowned Archive', category: 'ruin', text: 'Shelves of clay tablets under a skin of silt. The Vael recorded their experiments as carefully as their harvests, and their last tablets are all warnings about the same word: enough.' },
  { id: 'lanternfall_lore', title: 'Lanternfall Pier', category: 'ruin', text: 'A broken pier lined with iron lamp-posts. Windward sailors still leave a lit lantern here on the longest night, for whoever is out past the reef.' },
  { id: 'sleepers_ring_lore', title: 'The Sleepers’ Ring', category: 'mystery', text: 'Nineteen stone figures stand in a ring on the plain, faces turned inward. They were not scattered by chance: someone gathered them here, gently, before they were stilled.' },
  { id: 'herbwife_journal', title: 'The Herbwife’s Last Entry', category: 'history', text: 'A water-stained journal in an abandoned marsh hut: “The fever left no one to nurse. I am planting what I can, for whoever comes next.”' },
  { id: 'wardens_camp_lore', title: 'The Last Wardens’ Camp', category: 'history', text: 'Bedrolls still laid out around a cold fire, tools stacked as if for morning. The wardens did not flee the Quenching. They stayed to close the gate behind everyone else.' },
  { id: 'seven_silences', title: 'The Seven Silences', category: 'mystery', text: 'Seven places across Auren where people stopped mid-task and never resumed: a cairn, a tower, an archive, a pier, a ring, a hut, a camp. They were not abandoned. They were left in order, with care.' },
  { id: 'concord_vision', title: 'A Shared Hearth', category: 'history', text: 'A line on the monolith reads: “What six peoples keep apart, six peoples may kindle together.”' },
];
export const LORE_BY_ID: ReadonlyMap<string, LoreEntry> = new Map(LORE.map((l) => [l.id, l]));

export interface SiteDef {
  id: string; name: string; region: RegionId; offset: { x: number; z: number };
  kind: 'shrine' | 'ruin' | 'vault' | 'observatory' | 'grove' | 'quarry' | 'garden' | 'gate' | 'monolith' | 'hall';
  lore: string[];
  /** Hidden until a world event of this kind (e.g. a drought) or a flag reveals it. */
  hidden?: { event?: string; flag?: string };
  dig?: { effort: number; artifacts: Bundle; lore: string[] };
}

export const SITES: readonly SiteDef[] = [
  { id: 'hearthstone_verdant', name: 'The Humming Stone', region: 'verdant_expanse', offset: { x: 30, z: 40 }, kind: 'shrine', lore: ['hearthstones', 'vael_age'] },
  { id: 'rootsong_grove', name: 'Rootsong Grove', region: 'verdant_expanse', offset: { x: -60, z: 20 }, kind: 'grove', lore: [] },
  { id: 'plains_monolith', name: 'The Leaning Monolith', region: 'sunken_plains', offset: { x: 60, z: 60 }, kind: 'monolith', lore: ['plains_monolith_lore', 'scattering'] },
  { id: 'tally_house', name: 'The Tally House', region: 'silverflow_basin', offset: { x: -40, z: 30 }, kind: 'ruin', lore: ['the_quenching'] },
  { id: 'sunken_hall', name: 'The Sunken Hall', region: 'silverflow_basin', offset: { x: 20, z: -40 }, kind: 'hall', lore: ['sunken_hall_lore', 'lattice_principle'], hidden: { event: 'drought' },
    dig: { effort: 60, artifacts: { relic: 2, lattice_shard: 1 }, lore: ['vael_metals'] } },
  { id: 'keystone_quarry', name: 'The Keystone Quarry', region: 'ironback_highlands', offset: { x: -20, z: 30 }, kind: 'quarry', lore: ['keystone_creed'] },
  { id: 'starwake_obs', name: 'The Starwake Observatory', region: 'endless_coast', offset: { x: 30, z: 20 }, kind: 'observatory', lore: ['emberwake_prophecy'] },
  { id: 'remedy_garden', name: 'The Remedy Garden', region: 'mistveil_wetlands', offset: { x: 10, z: 15 }, kind: 'garden', lore: ['remedy_book'] },
  { id: 'ashen_gate', name: 'The Ashen Gate', region: 'forgotten_reach', offset: { x: -30, z: 0 }, kind: 'gate', lore: ['cinder_key'] },
  { id: 'lattice_vault_reach', name: 'The Sealed Vault', region: 'forgotten_reach', offset: { x: 40, z: 40 }, kind: 'vault', lore: ['vault_door'], hidden: { flag: 'found_hearthstone' },
    dig: { effort: 100, artifacts: { lattice_shard: 3, relic: 3 }, lore: ['lattice_heart'] } },
  { id: 'travellers_cairn', name: 'The Traveller’s Cairn', region: 'verdant_expanse', offset: { x: -25, z: -45 }, kind: 'ruin', lore: ['kairo_memory_cairn'] },
  { id: 'wardens_watchtower', name: 'The Warden’s Watchtower', region: 'ironback_highlands', offset: { x: 35, z: -25 }, kind: 'ruin', lore: ['taven_watch_lore'] },
  { id: 'drowned_archive', name: 'The Drowned Archive', region: 'silverflow_basin', offset: { x: -55, z: -35 }, kind: 'hall', lore: ['drowned_archive_lore'], hidden: { flag: 'found_hearthstone' } },
  { id: 'lanternfall_pier', name: 'Lanternfall Pier', region: 'endless_coast', offset: { x: -35, z: -30 }, kind: 'ruin', lore: ['lanternfall_lore'] },
  { id: 'sleepers_ring', name: 'The Sleepers’ Ring', region: 'sunken_plains', offset: { x: -50, z: -45 }, kind: 'monolith', lore: ['sleepers_ring_lore'] },
  { id: 'herbwife_hut', name: 'The Herbwife’s Hut', region: 'mistveil_wetlands', offset: { x: -35, z: 40 }, kind: 'ruin', lore: ['herbwife_journal'] },
  { id: 'last_wardens_camp', name: 'The Last Wardens’ Camp', region: 'forgotten_reach', offset: { x: -60, z: -35 }, kind: 'ruin', lore: ['wardens_camp_lore'] },
];

export interface EndingDef { id: string; title: string; path: string; text: string; requires: Cond }
export const ENDINGS: readonly EndingDef[] = [
  { id: 'rekindling', title: 'The Rekindling', path: 'path_rekindle', requires: { t: 'any', of: [{ t: 'era', min: 4 }, { t: 'tier', min: 'town' }] },
    text: 'You wake the lattice. Forges burn without fire and engines hum on warmth drawn from the deep stones. Auren enters a bright, hungry age, and the Vael’s warning is still on the monolith for anyone who stops to read it.' },
  { id: 'concord', title: 'The Concord of Six', path: 'path_concord', requires: { t: 'all', of: [{ t: 'fragments', min: 4 }, { t: 'pacts', min: 3 }, { t: 'trust', min: 40 }] },
    text: 'Six peoples lay their fragments on one table. The vault opens to shared warmth, and the lattice wakes slowly, drawing only what the six agree to give. It is the slowest road and the steadiest.' },
  { id: 'quiet_hearth', title: 'The Quiet Hearth', path: 'path_seal', requires: { t: 'biodiversity', min: 0.8 },
    text: 'You let the lattice sleep. Silver stags graze on cool grass, ember bears den by warm stones, and the old hearth-songs become only songs. Auren lives gently, and without wonders.' },
  { id: 'ashes_remembered', title: 'Ashes Remembered', path: 'path_claim', requires: { t: 'flag', flag: 'always' },
    text: 'You take the Heart for yourself. The lattice wakes, but not for everyone. Tribes close their gates and the Vael’s mistake is made again, smaller and quicker.' },
  { id: 'embers_fade', title: 'Embers Fade', path: '*', requires: { t: 'flag', flag: 'always' },
    text: 'You stand before the Heart and the world is not ready: the peoples are divided, the land is thin, the hands are too few. The stone cools. Perhaps the next generation will try again.' },
];

export interface HistoryEntry { day: number; kind: string; text: string }
export interface StorySave {
  discovered: Record<string, number>; revealed: string[]; dig: Record<string, number>; lore: Record<string, number>;
  flags: Record<string, boolean>; history: HistoryEntry[]; visited: string[]; ending: { id: string; day: number } | null;
}
export interface DigResult { ok: boolean; reason?: string; progress?: number; complete?: boolean }

export class StorySystem {
  private discovered = new Map<string, number>();
  private revealed = new Set<string>();
  private dig = new Map<string, number>();
  private lore = new Map<string, number>();
  private flags = new Map<string, boolean>();
  private visited = new Set<string>();
  history: HistoryEntry[] = [];
  ending: { id: string; day: number } | null = null;
  private readonly sites = new Map<string, SiteDef>();

  constructor(private readonly d: { regions: RegionPort; events: EventPort; day: () => number }, sites: readonly SiteDef[] = SITES) {
    for (const s of sites) this.sites.set(s.id, s);
    this.flags.set('always', true);
  }

  // ---- history ---------------------------------------------------------
  record(kind: string, text: string, day = this.d.day()): void {
    this.history.push({ day, kind, text });
    if (this.history.length > 400) this.history.splice(0, this.history.length - 400);
  }

  // ---- flags -----------------------------------------------------------
  setFlag(flag: string, value = true): void {
    if (this.flags.get(flag) === value) return;
    this.flags.set(flag, value);
    this.d.events.emit('story:flag', { flag, value });
    if (flag === 'found_hearthstone') this.revealWhere((s) => s.hidden?.flag === flag);
  }
  hasFlag(flag: string): boolean { return this.flags.get(flag) === true; }
  fragments(): number { let n = 0; for (const [k, v] of this.flags) if (v && k.startsWith('frag_')) n++; return n; }

  // ---- lore ------------------------------------------------------------
  unlockLore(id: string): boolean {
    if (this.lore.has(id) || !LORE_BY_ID.has(id)) return false;
    this.lore.set(id, this.d.day());
    this.d.events.emit('story:loreUnlocked', { id });
    return true;
  }
  hasLore(id: string): boolean { return this.lore.has(id); }
  codex(): Array<LoreEntry & { day: number }> { return [...this.lore].map(([id, day]) => ({ ...(LORE_BY_ID.get(id) as LoreEntry), day })).sort((a, b) => a.day - b.day || (a.id < b.id ? -1 : 1)); }
  loreCount(): number { return this.lore.size; }

  // ---- sites & exploration ----------------------------------------------
  site(id: string): SiteDef | undefined { return this.sites.get(id); }
  allSites(): SiteDef[] { return [...this.sites.values()]; }
  sitePosition(id: string): { x: number; z: number } | null {
    const s = this.sites.get(id);
    if (!s) return null;
    const c = this.d.regions.center(s.region);
    const wanted = { x: c.x + s.offset.x, z: c.z + s.offset.z };
    return this.d.regions.settle?.(s.region, wanted) ?? wanted;
  }
  isHidden(id: string): boolean {
    const s = this.sites.get(id);
    return !!s?.hidden && !this.revealed.has(id) && !(s.hidden.flag && this.hasFlag(s.hidden.flag));
  }
  private revealWhere(pred: (s: SiteDef) => boolean): void {
    for (const s of this.sites.values()) if (pred(s) && !this.revealed.has(s.id)) { this.revealed.add(s.id); this.d.events.emit('world:discovery', { id: s.id, region: s.region }); }
  }
  /** A world event of this kind may uncover hidden sites (a drought lays a river bed bare). */
  revealByEvent(kind: string): void { this.revealWhere((s) => s.hidden?.event === kind); }
  siteFound(id: string): boolean { return this.discovered.has(id); }
  sitesFound(): number { return this.discovered.size; }
  visibleSites(): SiteDef[] { return this.allSites().filter((s) => !this.isHidden(s.id)); }

  discoverSite(id: string): boolean {
    const s = this.sites.get(id);
    if (!s || this.discovered.has(id) || this.isHidden(id)) return false;
    this.discovered.set(id, this.d.day());
    for (const l of s.lore) this.unlockLore(l);
    this.d.events.emit('story:siteDiscovered', { id, region: s.region });
    this.record('discovery', `Discovered ${s.name}.`);
    return true;
  }
  /** Site within `radius` of the position that is visible and undiscovered (auto-discovery while exploring). */
  siteNear(x: number, z: number, radius = 25): string | null {
    for (const s of this.visibleSites()) {
      if (this.discovered.has(s.id)) continue;
      const p = this.sitePosition(s.id);
      if (p && Math.hypot(p.x - x, p.z - z) <= radius) return s.id;
    }
    return null;
  }

  /** Archaeology: apply effort; on completion artifacts go to `sink` and more lore unlocks. */
  excavate(id: string, effort: number, sink: (item: string, qty: number) => void): DigResult {
    const s = this.sites.get(id);
    if (!s?.dig) return { ok: false, reason: 'notExcavatable' };
    if (!this.discovered.has(id)) return { ok: false, reason: 'notDiscovered' };
    const done = this.dig.get(id) ?? 0;
    if (done >= s.dig.effort) return { ok: false, reason: 'alreadyExcavated' };
    const now = Math.min(s.dig.effort, done + Math.max(0, effort));
    this.dig.set(id, now);
    if (now < s.dig.effort) return { ok: true, progress: now / s.dig.effort, complete: false };
    for (const [item, qty] of Object.entries(s.dig.artifacts)) sink(item, qty);
    for (const l of s.dig.lore) this.unlockLore(l);
    this.setFlag(`excavated_${id}`);
    this.record('archaeology', `Excavated ${s.name}.`);
    return { ok: true, progress: 1, complete: true };
  }

  // ---- regions ---------------------------------------------------------
  visitRegion(r: RegionId): boolean {
    if (this.visited.has(r)) return false;
    this.visited.add(r);
    this.d.events.emit('world:regionEntered', { region: r });
    return true;
  }
  regionsVisited(): number { return this.visited.size; }

  // ---- endings ---------------------------------------------------------
  /** Chosen path + world state → ending. Hostile neighbours turn any non-concord path to ruin. */
  resolveEnding(q: WorldQuery): EndingDef {
    const path = ['path_concord', 'path_rekindle', 'path_seal', 'path_claim'].find((p) => this.hasFlag(p)) ?? '*';
    let pick: EndingDef | undefined;
    if (q.hostile() >= 2 && path !== 'path_concord') pick = ENDINGS.find((e) => e.id === 'ashes_remembered');
    else pick = ENDINGS.find((e) => e.path === path && evalCond(e.requires, q));
    pick ??= ENDINGS.find((e) => e.id === 'embers_fade') as EndingDef;
    if (!this.ending) {
      this.ending = { id: pick.id, day: q.day() };
      this.record('ending', `${pick.title}: ${pick.text}`);
      this.d.events.emit('story:ending', { id: pick.id, title: pick.title });
    }
    return pick;
  }

  serialize(): StorySave {
    return {
      discovered: Object.fromEntries(this.discovered), revealed: [...this.revealed].sort(), dig: Object.fromEntries(this.dig), lore: Object.fromEntries(this.lore),
      flags: Object.fromEntries([...this.flags].filter(([k]) => k !== 'always')), history: this.history.map((h) => ({ ...h })), visited: [...this.visited].sort(), ending: this.ending ? { ...this.ending } : null,
    };
  }
  deserialize(s: StorySave): void {
    const nums = (r: Record<string, number> | undefined): Array<[string, number]> => Object.entries(r ?? {}).filter(([, v]) => Number.isFinite(v));
    this.discovered = new Map(nums(s.discovered).filter(([k]) => this.sites.has(k)));
    this.revealed = new Set((s.revealed ?? []).filter((k) => this.sites.has(k)));
    this.dig = new Map(nums(s.dig).filter(([k]) => this.sites.has(k)));
    this.lore = new Map(nums(s.lore).filter(([k]) => LORE_BY_ID.has(k)));
    this.flags = new Map(Object.entries(s.flags ?? {}).filter(([, v]) => typeof v === 'boolean')); this.flags.set('always', true);
    this.history = (s.history ?? []).map((h) => ({ ...h }));
    this.visited = new Set(s.visited ?? []);
    this.ending = s.ending ? { ...s.ending } : null;
  }
}
