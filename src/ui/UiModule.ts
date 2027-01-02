import type { IUiService } from '@/shared/contracts/game';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export const UI_CSS = `
.ew-root{position:absolute;inset:0;pointer-events:none;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#f3e9d8}
.ew-panel{background:rgba(14,17,22,.82);border:1px solid rgba(255,138,61,.35);border-radius:14px;backdrop-filter:blur(6px);box-shadow:0 8px 30px rgba(0,0,0,.45)}
.ew-btn{pointer-events:auto;cursor:pointer;border:1px solid rgba(255,138,61,.6);background:rgba(255,138,61,.12);color:#fff;font:600 16px system-ui;padding:12px 22px;border-radius:10px;min-width:220px;min-height:44px}
.ew-btn:hover,.ew-btn:focus-visible{background:rgba(255,138,61,.3)}
/* Keyboard focus must always be visible (WCAG 2.4.7): one consistent ring for every interactive control. */
.ew-btn:focus-visible,.ew-input:focus-visible,.ew-screen button:focus-visible,.ew-screen input:focus-visible,.ew-screen select:focus-visible,.ew-screen [tabindex]:focus-visible,.ew-map canvas:focus-visible,.ew-map-zoom button:focus-visible{outline:3px solid #ffd27a;outline-offset:2px}
.ew-btn{touch-action:manipulation;-webkit-tap-highlight-color:transparent}
button,a,label,summary,[role=button]{touch-action:manipulation}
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
.ew-settings-tabs{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:6px 0 10px}
.ew-settings-tabs .ew-btn{min-height:44px}
.ew-settings-tabs .ew-tab-on{background:rgba(217,177,139,.28);border-color:#f2d3b0}
.ew-settings-body{width:min(680px,94vw);display:flex;flex-direction:column;gap:2px}
.ew-setting-row{display:flex;justify-content:space-between;align-items:center;gap:14px;min-height:44px;padding:2px 6px;border-bottom:1px solid rgba(255,255,255,.07);font:600 13px system-ui}
.ew-setting-row input[type=checkbox]{width:24px;height:24px}
.ew-setting-row .ew-btn{min-width:130px;min-height:40px}
.ew-setting-slider{display:flex;gap:8px;align-items:center}.ew-setting-slider input{width:min(220px,40vw)}.ew-setting-slider output{min-width:34px;text-align:right}
.ew-keylist{display:grid;gap:0;margin:8px 0}
.ew-root.ew-large-text{font-size:118%}.ew-root.ew-large-text .ew-btn,.ew-root.ew-large-text .ew-setting-row{font-size:1.12em}
.ew-root.ew-large-controls{--touch-size:clamp(58px,15vmin,76px)}.ew-root.ew-large-controls .ew-action-pad{--touch-size:clamp(58px,15vmin,76px)}.ew-root.ew-large-controls .ew-btn{min-height:52px}
.ew-root.ew-high-contrast{--ew-fg:#fff;color:#fff}.ew-root.ew-high-contrast .ew-panel,.ew-root.ew-high-contrast .ew-screen{background:#000!important;border-color:#fff!important}.ew-root.ew-high-contrast .ew-btn{background:#000!important;color:#fff!important;border:2px solid #fff!important}.ew-root.ew-high-contrast .ew-menu-copy,.ew-root.ew-high-contrast .ew-menu-help{color:#fff!important;opacity:1!important;text-shadow:none!important}
.ew-root.ew-clear-feedback button:focus-visible,.ew-root.ew-clear-feedback input:focus-visible,.ew-root.ew-clear-feedback select:focus-visible{outline:3px solid #ffd54a!important;outline-offset:3px}.ew-root.ew-clear-feedback button:active{transform:scale(.97);filter:brightness(1.4)}
.ew-loading-screen .ew-sub{letter-spacing:.24em;color:#dca779}
@media(max-width:600px){.ew-main-menu{padding:24px;align-items:center;text-align:center}.ew-menu-actions{align-items:center;width:100%}.ew-menu-actions .ew-btn{width:min(100%,290px);text-align:center}.ew-menu-copy{font-size:14px}.ew-menu-help{font-size:10px}}

.ew-touch{position:absolute;inset:0;z-index:20;pointer-events:none;user-select:none;-webkit-user-select:none;touch-action:none}
.ew-touch-zone{position:absolute;top:0;bottom:0;pointer-events:auto;touch-action:none}
.ew-touch-zone--left{left:0}.ew-touch-zone--right{right:0}
.ew-quick-pad{position:absolute;left:max(10px,env(safe-area-inset-left,0px));top:calc(max(10px,env(safe-area-inset-top,0px)) + 50px);display:flex;gap:6px;flex-wrap:wrap;max-width:58vw;pointer-events:none}
.ew-system-pad{position:absolute;left:max(10px,env(safe-area-inset-left,0px));top:max(10px,env(safe-area-inset-top,0px));display:flex;gap:7px;pointer-events:none}
.ew-action-pad{--touch-size:clamp(44px,12vmin,58px);position:absolute;right:max(10px,env(safe-area-inset-right,0px));bottom:max(10px,env(safe-area-inset-bottom,0px));display:grid;grid-template-columns:repeat(3,var(--touch-size));grid-auto-rows:var(--touch-size);gap:5px;pointer-events:none}
.ew-tbtn{position:relative;pointer-events:auto;width:var(--touch-size,52px);height:var(--touch-size,52px);min-width:44px;min-height:44px;box-sizing:border-box;border-radius:50%;background:rgba(14,17,22,.72);border:2px solid rgba(255,174,102,.72);color:#fff;font:800 clamp(8px,2.2vmin,11px)/1 system-ui;letter-spacing:.02em;display:flex;align-items:center;justify-content:center;padding:2px;white-space:nowrap;touch-action:none;-webkit-tap-highlight-color:transparent;box-shadow:0 2px 10px #0008}
.ew-tbtn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.ew-tbtn.on{background:rgba(255,138,61,.65);border-color:#ffd1a8;transform:scale(.96)}
.ew-tbtn--pause,.ew-tbtn--menu,.ew-tbtn--quick-build,.ew-tbtn--quick-character{position:relative;width:auto;height:42px;min-width:44px;min-height:42px;border-radius:11px;padding:0 10px;font-size:10px}
.ew-stick{position:absolute;width:120px;height:120px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);display:none;pointer-events:none;box-sizing:border-box}
.ew-stick i{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:rgba(255,138,61,.62);box-shadow:0 2px 10px #0008}
.ew-frontier-overlay{display:flex;flex-direction:column;min-height:0}
.ew-frontier-overlay>div:first-child{flex:0 0 auto}
.ew-frontier-overlay>div:nth-child(2){flex:0 0 auto;min-height:48px;scrollbar-width:thin;-webkit-overflow-scrolling:touch;touch-action:pan-x}
.ew-frontier-overlay>div:last-child{flex:1 1 auto;min-height:0;height:auto!important;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}
@media(max-width:600px){.ew-frontier-overlay{inset:2vh 2vw!important;border-radius:12px}.ew-frontier-overlay .ew-btn{min-height:44px;touch-action:manipulation}.ew-frontier-overlay>div:first-child{padding:8px 10px!important}.ew-frontier-overlay>div:first-child strong{font-size:10px!important}.ew-frontier-overlay>div:nth-child(2){padding:6px!important}.ew-frontier-overlay>div:nth-child(2) .ew-btn{font-size:11px!important;padding:8px 10px!important}.ew-frontier-overlay>div:last-child{padding:10px!important}}
/* Touch screens: nothing tappable is smaller than 44 px, whatever a panel's own style says. */
@media(pointer:coarse){button{min-width:44px!important;min-height:44px!important}}
@media(max-height:460px){.ew-action-pad{--touch-size:clamp(44px,11vmin,50px);gap:4px}.ew-system-pad{top:max(6px,env(safe-area-inset-top,0px));left:max(6px,env(safe-area-inset-left,0px))}.ew-tbtn--pause,.ew-tbtn--menu,.ew-tbtn--quick-build,.ew-tbtn--quick-character{height:38px;min-height:38px}.ew-frontier-overlay{inset:1vh 1vw!important}.ew-frontier-overlay>div:first-child{padding:5px 8px!important}.ew-frontier-overlay>div:nth-child(2){min-height:40px}.ew-frontier-overlay>div:last-child{padding:8px!important}}
@media(orientation:portrait) and (max-width:600px){.ew-action-pad{--touch-size:clamp(46px,11vmin,56px);right:max(8px,env(safe-area-inset-right,0px));bottom:max(8px,env(safe-area-inset-bottom,0px))}}

/* === EMBERWAKE: FRONTIER COMMAND LOBBY / TACTICAL HUD REDESIGN === */
.ew-root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#f5f7fb}
.ew-panel{background:rgba(8,13,22,.82);border:1px solid rgba(125,190,221,.22);border-radius:16px;backdrop-filter:blur(18px);box-shadow:0 18px 55px rgba(0,0,0,.42)}
.ew-main-menu{
  align-items:flex-start;justify-content:safe center;text-align:left;
  padding:clamp(22px,5vw,76px);gap:9px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;
  background:
    radial-gradient(ellipse at 76% 42%,rgba(38,117,151,.25),transparent 36%),
    linear-gradient(90deg,rgba(3,8,15,.96) 0%,rgba(4,12,21,.86) 38%,rgba(5,13,22,.38) 72%,rgba(3,8,14,.28) 100%),
    linear-gradient(0deg,rgba(2,7,13,.72),transparent 50%) !important;
}
.ew-main-menu:before{
 content:"EMBERWAKE  /  FRONTIER OPERATIONS                                      SEASON 01  •  OFFLINE WORLD";
 position:absolute;left:clamp(22px,5vw,76px);right:clamp(22px,5vw,76px);top:clamp(14px,3vh,28px);
 height:36px;border-bottom:1px solid rgba(180,216,231,.2);
 color:rgba(218,237,246,.72);font:700 10px/1.2 ui-monospace,monospace;letter-spacing:.2em;
 display:flex;align-items:flex-start;white-space:pre-wrap;pointer-events:none;
}
.ew-main-menu:after{
 content:"FIELD MAP  /  AUREN\\A\\A  ◈  VERDANT EXPANSE\\A  ───  RIVER BASIN\\A  ◇  IRONBACK RIDGE\\A\\A  DEPLOYMENT STATUS\\A  LOCAL WORLD  •  READY\\A  CONNECTION  •  OFFLINE";
 white-space:pre;position:absolute;right:clamp(18px,5vw,76px);top:27%;width:min(34vw,390px);min-height:290px;
 padding:24px;box-sizing:border-box;border:1px solid rgba(135,205,226,.27);border-radius:18px;
 background:
  radial-gradient(ellipse at 50% 45%,rgba(55,143,154,.24),transparent 55%),
  repeating-linear-gradient(0deg,transparent 0 29px,rgba(143,197,210,.08) 30px),
  repeating-linear-gradient(90deg,transparent 0 29px,rgba(143,197,210,.08) 30px),
  linear-gradient(145deg,rgba(10,31,43,.82),rgba(4,12,22,.82));
 box-shadow:0 22px 70px #0008,inset 0 0 45px rgba(64,151,172,.08);
 color:rgba(217,239,245,.78);font:700 10px/2.2 ui-monospace,monospace;letter-spacing:.13em;
 text-shadow:0 0 12px rgba(98,205,221,.3);pointer-events:none;
}
.ew-menu-eyebrow{font:800 10px system-ui;letter-spacing:.34em;color:#80d7e7;margin-top:24px}
.ew-menu-title{font-size:clamp(54px,9vw,108px);letter-spacing:.13em;line-height:.9;color:#f5fbff;
 text-shadow:0 5px 36px #000,0 0 32px rgba(91,199,218,.25)}
.ew-menu-sub{font:800 clamp(12px,1.8vw,17px) system-ui;letter-spacing:.34em;color:#80d7e7;margin:4px 0 10px}
.ew-menu-copy{max-width:min(490px,55vw);color:rgba(228,240,246,.8);font:400 clamp(13px,1.4vw,15px)/1.75 system-ui}
.ew-menu-actions{display:grid;grid-template-columns:repeat(2,minmax(150px,205px));gap:9px;margin:12px 0}
.ew-menu-actions .ew-btn{
 min-width:0;width:100%;min-height:48px;text-align:left;padding:12px 14px;border-radius:10px;
 border:1px solid rgba(131,197,218,.34);background:linear-gradient(135deg,rgba(12,31,44,.88),rgba(8,16,27,.88));
 color:#eaf7fb;font:800 11px/1.35 system-ui;letter-spacing:.09em;text-transform:uppercase;
 box-shadow:inset 0 1px rgba(255,255,255,.05),0 8px 20px rgba(0,0,0,.2);transition:transform .18s,border-color .18s,background .18s;
}
.ew-menu-actions .ew-btn:first-child{
 background:linear-gradient(110deg,#1c9bb0,#17647d);border-color:rgba(147,235,246,.8);
 color:#fff;box-shadow:0 8px 26px rgba(20,139,166,.28),inset 0 1px rgba(255,255,255,.24)
}
.ew-menu-actions .ew-btn:hover{transform:translateY(-2px);border-color:#8de4ef;background-color:rgba(29,94,115,.8)}
.ew-menu-actions .ew-btn:focus-visible{outline:2px solid #a8f0f7;outline-offset:3px}
.ew-menu-field-label{color:rgba(199,225,235,.75);font-size:9px;letter-spacing:.15em}
.ew-menu-field-label .ew-input{width:210px;background:rgba(5,15,25,.82);border:1px solid rgba(130,193,213,.3);border-radius:8px;color:#f4fbff}
.ew-menu-slot-status{color:#91c6d5}
.ew-menu-help{max-width:600px;color:rgba(199,224,234,.55);font-size:10px}
.ew-menu-footer{font:800 9px system-ui;letter-spacing:.28em;color:#7fc8d9;border-top:1px solid rgba(133,193,210,.2);padding-top:10px}
.ew-input{background:rgba(5,15,25,.86);border-color:rgba(130,193,213,.35);color:#f4fbff}
.ew-btn{border:1px solid rgba(127,200,220,.48);background:rgba(13,35,49,.82);color:#f3fbff;border-radius:10px}
.ew-btn:hover,.ew-btn:focus-visible{background:rgba(25,100,119,.72)}
.ew-tbtn{border:1.5px solid rgba(131,221,235,.8);background:linear-gradient(145deg,rgba(8,30,43,.88),rgba(3,12,22,.88));box-shadow:0 4px 16px #0009,inset 0 0 14px rgba(80,180,205,.12);color:#effcff}
.ew-tbtn.on{background:linear-gradient(145deg,rgba(23,153,177,.95),rgba(10,81,109,.95));border-color:#c1faff;box-shadow:0 0 18px rgba(55,197,220,.4)}
.ew-stick{border-color:rgba(153,223,235,.45);background:rgba(23,68,82,.22);backdrop-filter:blur(5px)}
.ew-stick i{background:linear-gradient(145deg,#45b8cb,#17647d);box-shadow:0 3px 14px #0009}
.ew-banner{color:#e7fbff;text-shadow:0 2px 22px #000,0 0 20px #40aabe}
@media(max-width:760px){
 .ew-main-menu{align-items:center;text-align:center;padding:62px 18px 20px;gap:7px;justify-content:center}
 .ew-main-menu:before{left:16px;right:16px;top:12px;font-size:8px;letter-spacing:.1em;text-align:left}
 .ew-main-menu:after{display:none}
 .ew-menu-eyebrow{margin-top:0;font-size:9px}
 .ew-menu-title{font-size:clamp(44px,13vw,72px)}
 .ew-menu-sub{font-size:11px;letter-spacing:.2em}
 .ew-menu-copy{max-width:540px;font-size:12px;line-height:1.55}
 .ew-menu-actions{grid-template-columns:repeat(2,minmax(0,1fr));width:min(100%,440px);gap:7px}
 .ew-menu-actions .ew-btn{width:100%;min-height:46px;text-align:center;padding:10px 7px;font-size:9px}
 .ew-menu-field-label{align-items:center;font-size:8px}
 .ew-menu-field-label .ew-input{width:min(42vw,190px);font-size:12px}
 .ew-menu-help{font-size:9px;line-height:1.45}
 .ew-menu-footer{font-size:8px;letter-spacing:.16em}
}
@media(max-height:620px) and (min-width:761px){
 .ew-main-menu{padding-top:55px;padding-bottom:12px;gap:5px}
 .ew-main-menu:after{top:24%;min-height:230px}
 .ew-menu-title{font-size:clamp(44px,7vw,76px)}
 .ew-menu-copy{font-size:12px;margin-bottom:5px}
 .ew-menu-actions{margin:5px 0;gap:6px}
 .ew-menu-actions .ew-btn{min-height:40px;padding:8px 12px}
}

/* Never clip the top of a screen whose content is taller than the viewport: centre with auto margins so the start stays reachable by scrolling. */
.ew-screen{justify-content:flex-start}
.ew-screen>:first-child{margin-top:auto}
.ew-screen>:last-child{margin-bottom:auto}
@media(max-height:820px) and (min-width:761px){.ew-main-menu{padding-top:60px;padding-bottom:28px;gap:8px}.ew-main-menu .ew-menu-copy{margin:0}}
@media(pointer:coarse){.ew-story-waiting{top:calc(214px + env(safe-area-inset-top,0px))!important}}
@media(pointer:coarse){.ew-system-pad button,.ew-quick-pad button{min-height:44px!important}}
@media(max-width:900px) and (max-height:500px){.ew-main-menu:after{display:none}}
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
    // A burst of story messages must not wipe out a warning (usually the answer to the player's own key press).
    while (this.toasts.childElementCount > 4) (this.toasts.querySelector(':scope > :not(.warning)') ?? this.toasts.firstElementChild)?.remove();
  }
}
