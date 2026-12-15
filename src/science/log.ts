export type LogKind = 'research' | 'discovery' | 'experiment' | 'age' | 'revival' | 'invention' | 'objective' | 'refinement' | 'study' | 'compound' | 'production' | 'note';

export interface LogEntry { id: number; day: number; kind: LogKind; title: string; text: string }

export const MAX_LOG_ENTRIES = 300;
export const MAX_NOTE_LENGTH = 400;

/** Research history, scientific notes and discovery notifications. */
export class ResearchLog {
  private entries: LogEntry[] = [];
  private nextId = 1;
  private pending: string[] = [];
  constructor(private readonly today: () => number = () => 0, private readonly notify: (message: string, kind: 'info' | 'success' | 'warning') => void = () => undefined) {}

  add(kind: LogKind, title: string, text: string, announce?: string): LogEntry {
    const e: LogEntry = { id: this.nextId++, day: Math.floor(this.today()), kind, title, text };
    this.entries.push(e);
    if (this.entries.length > MAX_LOG_ENTRIES) this.entries.splice(0, this.entries.length - MAX_LOG_ENTRIES);
    if (announce) { this.pending.push(announce); this.notify(announce, kind === 'revival' || kind === 'age' ? 'success' : 'info'); }
    return e;
  }

  /** Free-text scientific note written by the player. */
  addNote(text: string): LogEntry | null {
    const t = text.trim().slice(0, MAX_NOTE_LENGTH);
    if (!t) return null;
    return this.add('note', 'Field note', t);
  }

  list(kind?: LogKind): readonly LogEntry[] { return kind ? this.entries.filter((e) => e.kind === kind) : this.entries; }
  recent(n: number): LogEntry[] { return this.entries.slice(-n).reverse(); }
  drainNotifications(): string[] { const p = this.pending; this.pending = []; return p; }
  count(): number { return this.entries.length; }

  serialize(): { entries: LogEntry[]; nextId: number } { return { entries: this.entries.map((e) => ({ ...e })), nextId: this.nextId }; }

  restore(data: unknown): void {
    this.entries = []; this.pending = [];
    const d = (data ?? {}) as { entries?: unknown; nextId?: unknown };
    for (const e of Array.isArray(d.entries) ? d.entries : []) {
      if (!e || typeof e !== 'object') continue;
      const x = e as Partial<LogEntry>;
      if (typeof x.id === 'number' && typeof x.day === 'number' && typeof x.kind === 'string' && typeof x.title === 'string' && typeof x.text === 'string') this.entries.push({ id: x.id, day: x.day, kind: x.kind as LogKind, title: x.title, text: x.text });
    }
    this.entries = this.entries.slice(-MAX_LOG_ENTRIES);
    this.nextId = typeof d.nextId === 'number' && d.nextId > 0 ? d.nextId : this.entries.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  }
}
