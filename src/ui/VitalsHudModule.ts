import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { runtimeSettings } from '@/config/runtimeSettings';
import { BattleWorldToken } from '@/battleworld/BattleWorldModule';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import { Tokens } from '@/shared/tokens';
import { RECOVERY_TEXT, WARNING_TEXT, temperatureStatus, vitalsView } from './vitalsView';

/**
 * Survival vitals HUD. Everything shown comes from the live `GameplayApi.vitals.state`; nothing is a placeholder.
 * Level is conveyed by text and a marker as well as colour. Hidden outside gameplay, behind panels and during an arena
 * match (the arena HUD shows its own health and energy there).
 */
export class VitalsHudModule implements GameModule {
  readonly id = 'vitals-hud';
  readonly dependsOn = ['ui', 'gameplay', 'game', 'player'] as const;
  readonly optional = true;
  private box!: HTMLDivElement;
  private alert!: HTMLDivElement;
  private readonly fills = new Map<string, { row: HTMLElement; fill: HTMLElement; text: HTMLElement }>();
  private temp!: HTMLElement;
  private ctx!: GameContext;
  private offs: Array<() => void> = [];
  private wait = 0;
  private alertUntil = 0;
  private clock = 0;
  private readonly pending = new Set<string>();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const style = document.createElement('style');
    style.textContent = `.ew-vitals{position:absolute;left:calc(10px + env(safe-area-inset-left,0px));top:calc(158px + env(safe-area-inset-top,0px));z-index:6;width:132px;pointer-events:none;color:#f1ead8;font:600 11px/1.2 system-ui;text-shadow:0 1px 2px #000;background:rgba(10,18,20,.8);border:1px solid rgba(241,234,216,.25);border-radius:10px;padding:6px 8px}
.ew-vitals[hidden]{display:none}.ew-vital{margin:3px 0}.ew-vital b{display:flex;justify-content:space-between;font-weight:700}.ew-vital i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden;margin-top:2px}.ew-vital u{display:block;height:100%;width:100%;background:#6fcf7c;transform-origin:left;text-decoration:none}
.ew-vital[data-level=low] u{background:#e6b84a}.ew-vital[data-level=critical] u{background:#e5584f}.ew-vital[data-level=critical] b::before{content:'! '}.ew-vital[data-level=low] b::before{content:'· '}
.ew-vitals-temp{margin-top:4px;display:flex;justify-content:space-between;font-weight:700}.ew-vitals-temp[data-level=critical]::before{content:'! '}
.ew-vitals-alert{position:absolute;left:50%;top:calc(46px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:7;max-width:min(92vw,460px);padding:8px 14px;border-radius:10px;font:700 13px system-ui;pointer-events:none;border:1px solid;text-align:center}
.ew-vitals-alert[hidden]{display:none}.ew-vitals-alert[data-kind=warn]{background:rgba(120,24,20,.9);border-color:#ff8f86;color:#fff}.ew-vitals-alert[data-kind=ok]{background:rgba(22,70,40,.9);border-color:#8fe0a0;color:#fff}
.ew-vital[data-level=critical] u{animation:ew-vpulse 1s ease-in-out infinite}.ew-vitals[data-reduced-motion=true] .ew-vital u{animation:none}@media (prefers-reduced-motion:reduce){.ew-vital u{animation:none!important}}
@keyframes ew-vpulse{50%{opacity:.45}}
@media (pointer:coarse) and (orientation:portrait){.ew-vitals{left:auto;right:calc(10px + env(safe-area-inset-right,0px));top:calc(258px + env(safe-area-inset-top,0px))}}
@media (max-height:480px){.ew-vitals{width:196px;left:calc(10px + env(safe-area-inset-left,0px));right:auto;top:auto;bottom:calc(8px + env(safe-area-inset-bottom,0px));display:grid;grid-template-columns:1fr 1fr;gap:0 10px;padding:4px 8px}.ew-vitals-temp{grid-column:1 / -1;margin-top:2px}}`;
    this.box = document.createElement('div');
    this.box.className = 'ew-vitals'; this.box.setAttribute('role', 'group'); this.box.setAttribute('aria-label', 'Survival status'); this.box.hidden = true;
    for (const [id, label] of [['health', 'Health'], ['hunger', 'Food'], ['thirst', 'Water'], ['stamina', 'Stamina']] as const) {
      const row = document.createElement('div'); row.className = 'ew-vital'; row.setAttribute('role', 'meter'); row.setAttribute('aria-label', label);
      row.setAttribute('aria-valuemin', '0'); row.setAttribute('aria-valuemax', '100'); row.dataset['stat'] = id;
      const head = document.createElement('b'); const name = document.createElement('span'); name.textContent = label; const text = document.createElement('span'); head.append(name, text);
      const bar = document.createElement('i'); const fill = document.createElement('u'); bar.append(fill); row.append(head, bar);
      this.box.append(row); this.fills.set(id, { row, fill, text });
    }
    this.temp = document.createElement('div'); this.temp.className = 'ew-vitals-temp'; this.temp.dataset['testid'] = 'body-temp'; this.box.append(this.temp);
    this.alert = document.createElement('div'); this.alert.className = 'ew-vitals-alert'; this.alert.hidden = true; this.alert.setAttribute('role', 'alert');
    ctx.services.get(Tokens.Ui).root.append(style, this.box, this.alert);

    const bus = ctx.events as unknown as { on: (t: string, h: (p: unknown) => void) => () => void };
    this.offs.push(bus.on('vitals:critical', (p) => {
      const stat = String((p as { stat?: unknown } | null)?.stat ?? '');
      if (!WARNING_TEXT[stat]) return;
      this.pending.add(stat); this.say(WARNING_TEXT[stat]!, 'warn', 6);
    }));
    this.offs.push(bus.on('player:respawnRequested', () => { this.pending.clear(); this.alert.hidden = true; }));
  }

  private say(text: string, kind: 'warn' | 'ok', seconds: number): void {
    this.alert.textContent = text; this.alert.dataset['kind'] = kind; this.alert.hidden = false; this.alertUntil = this.clock + seconds;
  }

  update(frame: FrameInfo): void {
    this.clock += frame.realDt;
    const services = this.ctx.services;
    const inMatch = services.tryGet(BattleWorldToken)?.matchActive ?? false;
    const show = services.get(Tokens.Game).phase === 'playing' && !services.get(Tokens.Player).controlsLocked && !inMatch;
    this.box.hidden = !show;
    if (this.alert.hidden === false && this.clock > this.alertUntil) this.alert.hidden = true;
    if (!show) return;
    this.wait -= frame.realDt;
    if (this.wait > 0) return;
    this.wait = 0.2;
    const api = services.tryGet(GameplayApiToken);
    if (!api) return;
    const v = vitalsView(api.vitals.state);
    for (const r of v.rows) {
      const el = this.fills.get(r.id);
      if (!el) continue;
      el.fill.style.transform = `scaleX(${r.value / 100})`;
      el.text.textContent = String(r.value);
      el.row.dataset['level'] = r.level; el.row.setAttribute('aria-valuenow', String(r.value)); el.row.setAttribute('aria-valuetext', `${r.value} percent, ${r.level === 'ok' ? 'fine' : r.level}`);
    }
    const tl = `Temp ${v.temperature.celsius.toFixed(1)}°C`;
    this.temp.dataset['level'] = v.temperature.level;
    this.temp.textContent = `${tl} · ${v.temperature.label}${v.sick ? ' · Sick' : ''}`;
    // Recovery feedback once a stat that triggered a warning is back above the "low" mark.
    const s = api.vitals.state;
    const now: Record<string, number> = { health: s.health, hunger: s.hunger, thirst: s.thirst };
    for (const stat of [...this.pending]) {
      const recovered = stat === 'temperature' ? temperatureStatus(s.bodyTemp).level === 'ok' : (now[stat] ?? 0) > 40;
      if (recovered) { this.pending.delete(stat); this.say(RECOVERY_TEXT[stat]!, 'ok', 4); }
    }
    this.box.dataset['reducedMotion'] = String(runtimeSettings.reducedMotion);
  }

  dispose(): void { this.offs.splice(0).forEach((o) => o()); this.box?.remove(); this.alert?.remove(); }
}
