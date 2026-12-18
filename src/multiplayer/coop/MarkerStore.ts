import { MARKER_KINDS, MAX_MARKERS, type MarkerKind, type MarkerWire } from '../DuoProtocol';

export const MARKER_LABEL: Record<MarkerKind, string> = { resource: 'Resource', danger: 'Danger', camp: 'Camp', help: 'Need help', point: 'Look here' };
export const MARKER_COLOR: Record<MarkerKind, string> = { resource: '#7de0a0', danger: '#ff6a5a', camp: '#f0c46a', help: '#6ac8ff', point: '#ffffff' };
export const MARKER_GLYPH: Record<MarkerKind, string> = { resource: '◆', danger: '!', camp: '▲', help: '?', point: '●' };
export const MAX_MARKERS_PER_OWNER = 4;

export function isMarkerKind(value: unknown): value is MarkerKind {
  return typeof value === 'string' && (MARKER_KINDS as readonly string[]).includes(value);
}

/** Pure marker bookkeeping shared by host and guests. The host decides; everyone mirrors. */
export class MarkerStore {
  private items = new Map<string, MarkerWire>();
  onChange: (() => void) | null = null;

  list(): MarkerWire[] { return [...this.items.values()]; }
  get(id: string): MarkerWire | undefined { return this.items.get(id); }

  /** Add, enforcing the per-owner and global limits by evicting the oldest. Returns the ids evicted. */
  add(marker: MarkerWire): string[] {
    const evicted: string[] = [];
    this.items.delete(marker.id);
    const mine = [...this.items.values()].filter((m) => m.owner === marker.owner);
    while (mine.length >= MAX_MARKERS_PER_OWNER) { const old = mine.shift() as MarkerWire; this.items.delete(old.id); evicted.push(old.id); }
    while (this.items.size >= MAX_MARKERS) { const first = this.items.keys().next().value as string; this.items.delete(first); evicted.push(first); }
    this.items.set(marker.id, marker);
    this.onChange?.();
    return evicted;
  }
  remove(id: string): boolean {
    const had = this.items.delete(id);
    if (had) this.onChange?.();
    return had;
  }
  replaceAll(markers: readonly MarkerWire[]): void {
    this.items = new Map(markers.slice(0, MAX_MARKERS).map((m) => [m.id, m]));
    this.onChange?.();
  }
  removeByOwner(owner: string): void {
    for (const [id, m] of this.items) if (m.owner === owner) this.items.delete(id);
    this.onChange?.();
  }
  clear(): void { if (this.items.size) { this.items.clear(); this.onChange?.(); } }
}
