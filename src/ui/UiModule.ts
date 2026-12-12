import type { IUiService } from '@/shared/contracts/game';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export const UI_CSS = `
.ew-root{position:absolute;inset:0;pointer-events:none;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#f3e9d8}
.ew-panel{background:rgba(14,17,22,.82);border:1px solid rgba(255,138,61,.35);border-radius:14px;backdrop-filter:blur(6px);box-shadow:0 8px 30px rgba(0,0,0,.45)}
.ew-btn{pointer-events:auto;cursor:pointer;border:1px solid rgba(255,138,61,.6);background:rgba(255,138,61,.12);color:#fff;font:600 16px system-ui;padding:12px 22px;border-radius:10px;min-width:220px;min-height:44px}
.ew-btn:hover,.ew-btn:focus-visible{background:rgba(255,138,61,.3);outline:none}
.ew-btn{touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.ew-btn[disabled]{opacity:.4;cursor:not-allowed}
.ew-toasts{position:absolute;top:14px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;align-items:center}
.ew-toast{padding:9px 16px;font-size:14px;animation:ewfade 3.2s forwards}
.ew-toast.success{border-color:rgba(120,220,140,.6)}.ew-toast.warning{border-color:rgba(255,90,70,.7)}
@keyframes ewfade{0%{opacity:0;transform:translateY(-8px)}8%{opacity:1;transform:none}85%{opacity:1}100%{opacity:0}}
.ew-screen{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:16px;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;pointer-events:auto;touch-action:pan-y}
.ew-title{font:800 clamp(34px,8vw,68px)/1 system-ui;letter-spacing:.14em;color:#ffb27a;text-shadow:0 0 28px rgba(255,120,40,.55)}
.ew-sub{opacity:.8;font-size:clamp(13px,2.5vw,17px);margin-bottom:10px}
.ew-input{pointer-events:auto;background:rgba(0,0,0,.4);color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:9px 12px;font:15px system-ui;width:196px;text-align:center}
.ew-prompt{position:absolute;left:50%;bottom:22%;transform:translateX(-50%);padding:9px 18px;font-size:16px;font-weight:600;white-space:nowrap}
.ew-prompt b{color:#ffb27a;border:1px solid #ffb27a;border-radius:6px;padding:1px 7px;margin-right:8px}
.ew-banner{position:absolute;top:16%;left:0;right:0;text-align:center;font:700 clamp(24px,5vw,44px) system-ui;letter-spacing:.12em;text-shadow:0 2px 18px #000;opacity:0;transition:opacity .8s}
.ew-banner small{display:block;font-size:.4em;letter-spacing:.2em;opacity:.8;margin-top:4px}
.ew-banner.show{opacity:1}
.ew-debug{position:absolute;top:8px;left:8px;padding:8px 10px;font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre}
.ew-help{font-size:13px;opacity:.75;line-height:1.7;max-width:560px}
.ew-main-menu{align-items:flex-start;justify-content:center;text-align:left;padding:clamp(26px,7vw,104px);gap:10px}
.ew-menu-eyebrow{font:700 11px system-ui;letter-spacing:.34em;color:#d9b18b;opacity:.92}
.ew-menu-title{font-size:clamp(48px,9vw,104px);letter-spacing:.16em;line-height:.98;color:#f2d3b0;text-shadow:0 4px 36px rgba(0,0,0,.72),0 0 30px rgba(210,130,76,.2)}
.ew-menu-sub{font:700 clamp(14px,2vw,21px) system-ui;letter-spacing:.32em;color:#dca779;opacity:1;margin:0 0 8px}
.ew-menu-copy{max-width:520px;margin:0 0 12px;color:rgba(244,236,222,.84);font:400 clamp(14px,1.55vw,17px)/1.8 system-ui;text-shadow:0 2px 10px rgba(0,0,0,.7)}
.ew-menu-actions{display:flex;flex-direction:column;align-items:flex-start;gap:9px;margin:5px 0}
.ew-menu-actions .ew-btn{min-width:230px;text-align:left;letter-spacing:.06em;background:rgba(11,15,15,.68);border-color:rgba(211,155,108,.66)}
.ew-menu-actions .ew-btn:first-child{background:linear-gradient(110deg,rgba(153,83,46,.85),rgba(91,67,49,.75));border-color:rgba(244,195,149,.9)}
.ew-menu-actions .ew-btn:hover{transform:translateX(4px)}
.ew-menu-help{max-width:700px;font-size:11px;color:rgba(243,232,213,.62);margin-top:8px}
.ew-menu-footer{font:600 10px system-ui;letter-spacing:.32em;color:rgba(230,190,151,.7);margin-top:9px}
.ew-menu-field-label{display:flex;flex-direction:column;align-items:flex-start;gap:5px;color:rgba(243,232,213,.72);font:700 10px/1.4 system-ui;letter-spacing:.16em;margin:3px 0}
.ew-menu-field-label .ew-input{width:230px;text-align:left;box-sizing:border-box;background:rgba(8,12,12,.76);border-color:rgba(211,155,108,.42)}
.ew-menu-field-label select.ew-input{cursor:pointer}
.ew-menu-slot-status{font:11px/1.5 system-ui;color:rgba(243,232,213,.66);margin:-7px 0 2px;max-width:320px}
.ew-root.ew-reduced-motion *, .ew-root.ew-reduced-motion *::before, .ew-root.ew-reduced-motion *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
.ew-settings-screen .ew-menu-copy,.ew-info-screen .ew-menu-copy{max-width:620px;text-align:center;line-height:1.8}
.ew-loading-screen .ew-sub{letter-spacing:.24em;color:#dca779}
@media(max-width:600px){.ew-main-menu{padding:24px;align-items:center;text-align:center}.ew-menu-actions{align-items:center;width:100%}.ew-menu-actions .ew-btn{width:min(100%,290px);text-align:center}.ew-menu-copy{font-size:14px}.ew-menu-help{font-size:10px}}

.ew-touch{position:absolute;inset:0;z-index:20;pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none}
.ew-touch-zone{position:absolute;top:0;bottom:0;pointer-events:auto;touch-action:none}
.ew-touch-zone--left{left:0}.ew-touch-zone--right{right:0}
.ew-system-pad{position:absolute;left:max(10px,env(safe-area-inset-left,0px));top:max(10px,env(safe-area-inset-top,0px));display:flex;gap:7px;pointer-events:none}
.ew-action-pad{--touch-size:clamp(44px,12vmin,58px);position:absolute;right:max(10px,env(safe-area-inset-right,0px));bottom:max(10px,env(safe-area-inset-bottom,0px));display:grid;grid-template-columns:repeat(3,var(--touch-size));grid-auto-rows:var(--touch-size);gap:5px;pointer-events:none}
.ew-tbtn{position:relative;pointer-events:auto;width:var(--touch-size,52px);height:var(--touch-size,52px);min-width:44px;min-height:44px;box-sizing:border-box;border-radius:50%;background:rgba(14,17,22,.72);border:2px solid rgba(255,174,102,.72);color:#fff;font:800 clamp(8px,2.2vmin,11px)/1 system-ui;letter-spacing:.02em;display:flex;align-items:center;justify-content:center;padding:2px;white-space:nowrap;touch-action:none;-webkit-tap-highlight-color:transparent;box-shadow:0 2px 10px #0008}
.ew-tbtn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.ew-tbtn.on{background:rgba(255,138,61,.65);border-color:#ffd1a8;transform:scale(.96)}
.ew-tbtn--pause,.ew-tbtn--menu{position:relative;width:auto;height:42px;min-width:44px;min-height:42px;border-radius:11px;padding:0 12px;font-size:11px}
.ew-stick{position:absolute;width:120px;height:120px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);display:none;pointer-events:none;box-sizing:border-box}
.ew-stick i{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:rgba(255,138,61,.62);box-shadow:0 2px 10px #0008}
.ew-frontier-overlay{display:flex;flex-direction:column;min-height:0}
.ew-frontier-overlay>div:first-child{flex:0 0 auto}
.ew-frontier-overlay>div:nth-child(2){flex:0 0 auto;min-height:48px;scrollbar-width:thin;-webkit-overflow-scrolling:touch;touch-action:pan-x}
.ew-frontier-overlay>div:last-child{flex:1 1 auto;min-height:0;height:auto!important;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}
@media(max-width:600px){.ew-frontier-overlay{inset:2vh 2vw!important;border-radius:12px}.ew-frontier-overlay .ew-btn{min-height:44px;touch-action:manipulation}.ew-frontier-overlay>div:first-child{padding:8px 10px!important}.ew-frontier-overlay>div:first-child strong{font-size:10px!important}.ew-frontier-overlay>div:nth-child(2){padding:6px!important}.ew-frontier-overlay>div:nth-child(2) .ew-btn{font-size:11px!important;padding:8px 10px!important}.ew-frontier-overlay>div:last-child{padding:10px!important}}
@media(max-height:460px){.ew-action-pad{--touch-size:clamp(42px,11vmin,50px);gap:4px}.ew-system-pad{top:max(6px,env(safe-area-inset-top,0px));left:max(6px,env(safe-area-inset-left,0px))}.ew-tbtn--pause,.ew-tbtn--menu{height:38px;min-height:38px}.ew-frontier-overlay{inset:1vh 1vw!important}.ew-frontier-overlay>div:first-child{padding:5px 8px!important}.ew-frontier-overlay>div:nth-child(2){min-height:40px}.ew-frontier-overlay>div:last-child{padding:8px!important}}
@media(orientation:portrait) and (max-width:600px){.ew-action-pad{--touch-size:clamp(46px,11vmin,56px);right:max(8px,env(safe-area-inset-right,0px));bottom:max(8px,env(safe-area-inset-bottom,0px))}}
`;

export class UiModule implements GameModule {
  readonly id = 'ui';
  private root!: HTMLElement;
  private toasts!: HTMLElement;

  init(ctx: GameContext): void {
    const host = document.getElementById('ui') ?? document.body;
    const style = document.createElement('style');
    style.textContent = UI_CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.className = 'ew-root';
    this.toasts = document.createElement('div');
    this.toasts.className = 'ew-toasts';
    this.root.appendChild(this.toasts);
    host.appendChild(this.root);

    const service: IUiService = { root: this.root, toast: (m, k) => this.toast(m, k) };
    ctx.services.register(Tokens.Ui, service);
    ctx.events.on('ui:toast', (e) => this.toast(e.message, e.kind));
  }

  private toast(message: string, kind: 'info' | 'success' | 'warning' = 'info'): void {
    const el = document.createElement('div');
    el.className = `ew-panel ew-toast ${kind}`;
    el.textContent = message;
    this.toasts.appendChild(el);
    setTimeout(() => el.remove(), 3300);
    while (this.toasts.childElementCount > 4) this.toasts.firstElementChild?.remove();
  }
}
