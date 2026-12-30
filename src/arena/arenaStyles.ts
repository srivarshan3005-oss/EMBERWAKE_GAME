/** All arena CSS: Free-Fire-style lobby, match HUD and touch layout, written for this project (original art and names). */
export const ARENA_CSS = `
:root{--ar-fire-scale:1;--ar-fire-alpha:1;--ar-icon-scale:1;--ar-icon-alpha:.9}
/* ───── Lobby ───── */
.ar-lobby{position:absolute;inset:0;z-index:20;display:none;pointer-events:auto;color:#f5f7fb;font-family:Inter,system-ui,sans-serif;overflow:hidden;
 background:radial-gradient(ellipse at 62% 38%,rgba(120,70,255,.55),transparent 55%),radial-gradient(ellipse at 20% 90%,rgba(255,120,60,.25),transparent 50%),linear-gradient(160deg,#150b33,#0a1224 60%,#05080f)}
.ar-lobby:before{content:"";position:absolute;left:50%;top:12%;width:min(46vh,380px);aspect-ratio:1;transform:translateX(-50%);clip-path:polygon(50% 0,100% 100%,0 100%);background:linear-gradient(180deg,rgba(190,150,255,.9),rgba(90,60,220,.25));filter:blur(1px);opacity:.75}
.ar-lobby.ew-screen{padding:0;gap:0;text-align:left;overflow:hidden;touch-action:auto;display:none}
.ar-top{position:absolute;top:max(8px,env(safe-area-inset-top,0px));left:max(10px,env(safe-area-inset-left,0px));right:max(10px,env(safe-area-inset-right,0px));display:flex;gap:8px;align-items:center;z-index:3}
.ar-badge{display:flex;gap:8px;align-items:center;background:rgba(10,14,28,.7);border:1px solid rgba(160,140,255,.35);border-radius:12px;padding:5px 12px 5px 6px}
.ar-badge .ar-ava{width:38px;height:38px;border-radius:9px;overflow:hidden;border:2px solid #ffd27a}
.ar-badge b,.ar-badge small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px}.ar-badge b{font-size:13px;letter-spacing:.04em}.ar-badge small{opacity:.7;font-size:10px}
.ar-spacer{flex:1}
.ar-pill{display:flex;gap:6px;align-items:center;background:rgba(10,14,28,.72);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:5px 12px;font:800 13px system-ui}
.ar-pill i{width:16px;height:16px;border-radius:50%;display:inline-block}
.ar-gold i{background:radial-gradient(circle at 35% 30%,#fff2a8,#e0a800)}.ar-gem i{background:linear-gradient(135deg,#7df3ff,#2a7bff);transform:rotate(45deg);border-radius:3px;width:13px;height:13px}
.ar-left{position:absolute;left:max(10px,env(safe-area-inset-left,0px));top:80px;display:flex;flex-direction:column;gap:7px;z-index:3}
.ar-side{width:56px;height:50px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:linear-gradient(180deg,rgba(32,40,70,.9),rgba(14,18,36,.9));color:#fff;font:800 9px system-ui;letter-spacing:.04em;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:0}
.ar-side svg{width:20px;height:20px}.ar-side.on,.ar-side:hover,.ar-side:focus-visible{border-color:#ffd27a;background:linear-gradient(180deg,#5a3d10,#241707)}
.ar-stage{position:absolute;left:50%;bottom:12%;transform:translateX(-50%);height:min(66vh,440px);aspect-ratio:140/270;z-index:1;display:flex;align-items:flex-end;justify-content:center}
.ar-stage .ar-fig{height:100%;width:100%}
.ar-hero svg{display:block;width:100%;height:100%}
.ar-hero{--stone:0;filter:grayscale(var(--stone)) contrast(calc(1 + var(--stone)*.25)) brightness(calc(1 - var(--stone)*.12));transition:filter 1.6s ease}
.ar-hero .ar-cracks{opacity:var(--stone);transition:opacity 1.6s ease}
.ar-hero.thaw{animation:ar-thaw 1.8s ease}
@keyframes ar-thaw{0%{filter:grayscale(1) brightness(1.6) drop-shadow(0 0 14px #7df3ff)}60%{filter:grayscale(.4) brightness(1.25) drop-shadow(0 0 22px #7df3ff)}100%{filter:grayscale(0) drop-shadow(0 0 0 #7df3ff)}}
.ar-pet{position:absolute;right:-46%;bottom:0;width:62%}
.ar-name{position:absolute;left:max(10px,env(safe-area-inset-left,0px));bottom:max(56px,calc(env(safe-area-inset-bottom,0px) + 54px));z-index:2;display:flex;gap:8px;align-items:center;background:rgba(10,14,28,.78);border:1px solid rgba(255,210,122,.6);border-radius:8px;padding:5px 16px;font:800 13px system-ui;letter-spacing:.08em;white-space:nowrap}
.ar-name em{font-style:normal;color:#ffd27a;font-size:10px}
.ar-statebtn{position:absolute;left:max(10px,env(safe-area-inset-left,0px));bottom:max(96px,calc(env(safe-area-inset-bottom,0px) + 94px));z-index:2;display:flex;gap:6px}
.ar-chipbtn{min-height:44px;border:1px solid rgba(155,231,242,.55);background:rgba(10,30,44,.8);color:#d8faff;border-radius:999px;padding:6px 14px;font:800 11px system-ui;letter-spacing:.06em;cursor:pointer}
.ar-chipbtn:hover{background:rgba(25,100,119,.8)}
.ar-right{position:absolute;right:max(10px,env(safe-area-inset-right,0px));top:62px;max-height:calc(100% - 150px);overflow:hidden;width:min(210px,32vw);display:flex;flex-direction:column;gap:7px;z-index:3}
.ar-card{background:rgba(10,14,28,.72);border:1px solid rgba(160,140,255,.3);border-radius:12px;padding:8px 10px}
.ar-card h4{margin:0 0 6px;font:800 10px system-ui;letter-spacing:.14em;color:#b9a8ff}
.ar-slot{display:flex;gap:8px;align-items:center;padding:5px 6px;border-radius:8px;background:rgba(255,255,255,.05);margin-bottom:4px;font:700 11px system-ui}
.ar-slot:before{content:attr(data-n);width:18px;height:18px;border-radius:5px;background:#f0a030;color:#111;font-weight:900;text-align:center;line-height:18px}
.ar-slot[data-n="2"]:before{background:#5b8cff}.ar-slot[data-n="3"]:before{background:#e86bb0}.ar-slot[data-n="4"]:before{background:#9a6bff}
.ar-slot.off{opacity:.35}.ar-slot small{opacity:.65;font-weight:600}
.ar-bottom{position:absolute;right:max(10px,env(safe-area-inset-right,0px));bottom:max(10px,env(safe-area-inset-bottom,0px));display:flex;gap:8px;align-items:stretch;z-index:3}
.ar-mode{min-width:150px;padding:8px 12px;border-radius:10px;border:2px solid #b9a8ff;background:linear-gradient(135deg,#352166,#1a1033);color:#fff;font:800 12px system-ui;letter-spacing:.06em;text-align:left;cursor:pointer}
.ar-mode small{display:block;opacity:.75;font-weight:600;font-size:10px;margin-top:2px}
.ar-start{white-space:nowrap;min-width:min(210px,34vw);border-radius:10px;border:2px solid #fff3b0;background:linear-gradient(180deg,#ffd23f,#e08a00);color:#2a1800;font:900 clamp(20px,4.4vh,32px) system-ui;letter-spacing:.06em;cursor:pointer;box-shadow:0 0 22px rgba(255,190,40,.55)}
.ar-start:active{transform:scale(.97)}
.ar-bl{position:absolute;left:max(10px,env(safe-area-inset-left,0px));bottom:max(10px,env(safe-area-inset-bottom,0px));display:flex;gap:7px;z-index:3}
.ar-bl .ar-chipbtn{border-radius:10px}
@media(max-width:720px) and (orientation:landscape){.ar-mode{min-width:112px;max-width:124px;padding:6px 8px}.ar-mode small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ar-start{min-width:128px}.ar-bl .ar-chipbtn{padding:8px 9px;font-size:10px;min-height:44px}.ar-bl{gap:5px;flex-wrap:wrap;max-width:calc(100vw - 280px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px))}}
/* portrait phones: stack the bottom controls instead of overlapping them */
@media(orientation:portrait){
.ar-title{display:none}
.ar-bottom{left:max(10px,env(safe-area-inset-left,0px));right:max(10px,env(safe-area-inset-right,0px))}
.ar-mode{flex:1;min-width:0}.ar-start{flex:1.2;min-width:0;font-size:22px}
.ar-bl{bottom:calc(max(10px,env(safe-area-inset-bottom,0px)) + 74px)}
.ar-name{bottom:calc(max(10px,env(safe-area-inset-bottom,0px)) + 120px)}
.ar-statebtn{bottom:calc(max(10px,env(safe-area-inset-bottom,0px)) + 162px)}
.ar-stage{height:min(46vh,420px);bottom:26%}
.ar-pet{right:-34%;width:52%}
.ar-panel{left:max(10px,env(safe-area-inset-left,0px));top:auto;height:calc(100% - 150px);bottom:max(10px,env(safe-area-inset-bottom,0px))}
.ar-left{flex-direction:row;top:70px;left:max(10px,env(safe-area-inset-left,0px))}
.ar-ph{position:sticky;top:0}
}
/* panels */
.ar-panel{position:absolute;left:78px;right:max(10px,env(safe-area-inset-right,0px));top:68px;bottom:max(10px,env(safe-area-inset-bottom,0px));z-index:4;background:rgba(8,10,22,.94);border:1px solid rgba(160,140,255,.4);border-radius:14px;padding:12px 14px;display:none;flex-direction:column;overflow:hidden}
.ar-panel.show{display:flex}
.ar-ph{display:flex;align-items:center;gap:10px;margin-bottom:8px}.ar-ph h3{margin:0;font:900 15px system-ui;letter-spacing:.14em;color:#ffd27a;flex:1}
.ar-x{width:34px;height:34px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.08);color:#fff;font:900 16px system-ui;cursor:pointer}
.ar-scroll{overflow:auto;flex:1;min-height:0}
.ar-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.ar-tile{position:relative;border:2px solid rgba(255,255,255,.18);border-radius:10px;background:#0d1426;color:#fff;padding:0;cursor:pointer;overflow:hidden;text-align:left}
.ar-tile.sel{border-color:#ffd27a;box-shadow:0 0 14px rgba(255,210,122,.5)}
.ar-tile .ar-hero{aspect-ratio:1}
.ar-tile span{display:block;padding:5px 8px 7px;font:800 11px system-ui;letter-spacing:.05em;background:rgba(0,0,0,.5)}
.ar-tile small{display:block;font-weight:600;opacity:.75;font-size:9.5px;letter-spacing:0}
.ar-lock{position:absolute;top:5px;right:5px;background:rgba(0,0,0,.7);border-radius:6px;padding:2px 6px;font:800 9px system-ui;color:#ffd27a}
.ar-detail{margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.ar-detail p{margin:0;font-size:12px;opacity:.85;flex:1;min-width:160px}
.ar-cta{border:2px solid #fff3b0;background:linear-gradient(180deg,#ffd23f,#e08a00);color:#2a1800;border-radius:9px;padding:9px 16px;font:900 12px system-ui;letter-spacing:.06em;cursor:pointer}
.ar-cta[disabled]{filter:grayscale(1);opacity:.5;cursor:not-allowed}
.ar-maps{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px}
.ar-map{border-radius:12px;border:2px solid rgba(255,255,255,.18);padding:0;overflow:hidden;background:#0d1426;color:#fff;cursor:pointer;text-align:left}
.ar-map.sel{border-color:#ffd27a;box-shadow:0 0 14px rgba(255,210,122,.5)}
.ar-map canvas{display:block;width:100%;aspect-ratio:1.5}
.ar-map div{padding:7px 9px;font:800 12px system-ui}.ar-map small{display:block;font-weight:600;opacity:.75;font-size:10px;margin-top:2px}
.ar-bundles{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:9px}
.ar-bundle{border-radius:12px;border:2px solid rgba(255,255,255,.18);overflow:hidden;background:#0d1426}
.ar-bundle.sel{border-color:#ffd27a}
.ar-bundle .art{height:78px;position:relative}.ar-bundle .art:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(0,0,0,.5),transparent)}
.ar-bundle .art svg{position:absolute;left:50%;bottom:-12px;height:96px;transform:translateX(-50%)}
.ar-bundle .bd{padding:7px 9px}.ar-bundle b{font:800 12px system-ui}.ar-bundle small{display:block;opacity:.75;font-size:10px;margin:2px 0 6px}
.ar-hud-prev{position:relative;width:min(520px,100%);aspect-ratio:2.1;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:linear-gradient(180deg,#2a6fa8,#6aa86f 70%,#556b52);overflow:hidden}
.ar-hud-prev .f{position:absolute;right:7%;bottom:12%;width:calc(22% * var(--ar-fire-scale));aspect-ratio:1;border-radius:50%;border:3px solid #ffc83a;background:rgba(20,20,30,.6);opacity:var(--ar-fire-alpha);color:#fff;padding:5%;box-sizing:border-box}
.ar-hud-prev .i{position:absolute;width:calc(11% * var(--ar-icon-scale));aspect-ratio:1;border-radius:50%;background:rgba(20,20,30,.6);border:2px solid rgba(255,255,255,.7);opacity:var(--ar-icon-alpha);color:#fff;padding:2%;box-sizing:border-box}
.ar-sliders{display:grid;gap:8px;margin-top:10px;max-width:520px}
.ar-sliders label{display:grid;grid-template-columns:130px 1fr 42px;gap:8px;align-items:center;font:700 11px system-ui}
.ar-sliders input{width:100%}
.ar-presets{display:flex;gap:6px;margin:8px 0;flex-wrap:wrap}
.ar-presets .ar-chipbtn.on{background:#e08a00;color:#2a1800;border-color:#fff3b0}
.ar-note{font-size:10.5px;opacity:.7;margin-top:8px;max-width:520px;line-height:1.5}
.ar-toast{position:absolute;left:50%;top:70px;transform:translateX(-50%);z-index:9;background:rgba(10,14,28,.92);border:1px solid #ffd27a;border-radius:10px;padding:8px 16px;font:800 12px system-ui;display:none}
@media(max-height:480px){.ar-side{height:42px;width:50px}.ar-left{top:68px;gap:5px}.ar-stage{height:60vh;bottom:14%}.ar-panel{top:50px}.ar-right{top:54px}}
@media(max-width:700px){.ar-right{display:none}.ar-panel{left:66px}}
@media(max-width:900px){.ar-revive{left:64%}}
@media(orientation:portrait){.ar-revive{left:50%;top:222px}.ar-vitals{left:max(10px,env(safe-area-inset-left,0px));transform:none;bottom:96px;width:120px}}

@media(max-height:400px) and (orientation:landscape){.ar-side{height:37px;gap:1px}.ar-side svg{width:16px;height:16px}.ar-left{gap:4px}}
/* Original menu fix: centred content taller than the viewport was clipped at the top (title cut off). */
.ew-screen.ew-main-menu{justify-content:safe center}
.ew-main-menu .ew-title.ew-menu-title{font-size:clamp(34px,min(8vw,10vh),68px)}
/* ───── Match HUD ───── */
.ar-hud{position:absolute;inset:0;z-index:7;pointer-events:none;display:none;font-family:Inter,system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000}
.ar-compass{position:absolute;top:max(6px,env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);width:min(340px,44vw);height:26px;border-radius:6px;background:rgba(0,0,0,.35)}
.ar-compass canvas{width:100%;height:100%;display:block}
.ar-zone{position:absolute;top:calc(max(6px,env(safe-area-inset-top,0px)) + 32px);left:50%;transform:translateX(-50%);display:flex;gap:6px;align-items:center;background:rgba(0,0,0,.55);border-radius:4px;padding:3px 14px;font:800 12px system-ui;letter-spacing:.05em;white-space:nowrap}
.ar-zone i{width:9px;height:12px;border:2px solid #ffc83a;border-radius:2px 2px 4px 4px;display:inline-block}
.ar-zone.alert{background:rgba(170,30,30,.75)}
.ar-stats{position:absolute;top:max(6px,env(safe-area-inset-top,0px));left:calc(50% + min(170px,22vw) + 8px);display:flex;gap:3px}
.ar-stat{display:flex;gap:5px;align-items:center;background:rgba(0,0,0,.5);border-radius:4px;padding:3px 9px;font:800 12px system-ui}
.ar-stat.alive{background:#1c7fa8}.ar-stat.kills{background:#9c1f24}
.ar-feed{position:absolute;left:max(10px,env(safe-area-inset-left,0px));bottom:120px;display:flex;flex-direction:column;gap:3px;max-width:44vw}
.ar-feed div{background:rgba(120,20,20,.7);border-left:3px solid #ff5a4d;padding:3px 9px;font:700 11px system-ui;animation:ar-in .25s ease}
@keyframes ar-in{from{opacity:0;transform:translateX(-14px)}}
.ar-vitals{position:absolute;left:50%;bottom:max(8px,env(safe-area-inset-bottom,0px));transform:translateX(-50%);width:min(300px,34vw);font:800 10px system-ui}
.ar-bar{position:relative;height:9px;background:rgba(0,0,0,.6);border:1px solid rgba(255,255,255,.35);margin-top:3px;overflow:hidden}
.ar-bar i{position:absolute;inset:0 auto 0 0;transition:width .15s}.ar-bar.hp i{background:#fff}.ar-bar.ep i{background:linear-gradient(90deg,#ff5a4d,#ffb347)}
.ar-bar.hp.low i{background:#ff5a4d}
.ar-bar em{position:absolute;right:4px;top:-1px;font-style:normal;font-size:8px;color:#000;mix-blend-mode:difference}
.ar-slots{position:absolute;right:max(10px,env(safe-area-inset-right,0px));top:42%;display:flex;flex-direction:column;gap:4px;align-items:flex-end}
.ar-slot2{min-width:88px;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.3);padding:4px 8px;font:700 10px system-ui;display:flex;justify-content:space-between;gap:10px}
.ar-slot2 b{color:#ffc83a}
.ar-revive{position:absolute;left:50%;top:calc(max(6px,env(safe-area-inset-top,0px)) + 62px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;pointer-events:auto;z-index:2}
.ar-revive .msg{background:rgba(0,0,0,.65);border:1px solid #9be7f2;padding:5px 16px;font:800 13px system-ui;letter-spacing:.06em}
.ar-revive .row{display:flex;gap:8px}
.ar-revive button{min-height:46px;min-width:150px;border:2px solid #fff;background:linear-gradient(180deg,#46d1c0,#12727a);color:#fff;font:900 14px system-ui;letter-spacing:.07em;cursor:pointer}
.ar-revive button.alt{background:rgba(0,0,0,.6);min-width:90px;border-color:#aaa}
.ar-revive button[disabled]{filter:grayscale(1);opacity:.55;cursor:not-allowed}
.ar-stonefx{position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(120,125,120,.12) 25%,rgba(90,96,92,.85) 100%);transition:opacity .2s;mix-blend-mode:normal;z-index:1}
.ar-grade{position:absolute;inset:0;pointer-events:none;z-index:0}
/* ───── Touch layout (Free-Fire style cluster) ───── */
.ew-touch .ew-action-pad{display:block!important;position:absolute;right:0;bottom:0;width:min(46vw,380px);height:min(66vh,300px);grid-template-columns:none;pointer-events:none}
.ew-touch .ew-action-pad .ew-tbtn{position:absolute;border-radius:50%;width:calc(var(--t,52px) * var(--ar-icon-scale));height:calc(var(--t,52px) * var(--ar-icon-scale));opacity:var(--ar-icon-alpha);background:rgba(16,18,28,.62);border:2px solid rgba(255,255,255,.75);color:#fff;padding:0;box-shadow:0 2px 8px #0008}
.ew-touch .ew-tbtn svg{width:56%;height:56%}
.ew-touch .ew-tbtn .lbl{position:absolute;bottom:-1px;font:800 7px system-ui;opacity:.8}
.ew-touch .ew-action-pad .ew-tbtn--hit{--t:clamp(78px,24vmin,118px);right:max(14px,env(safe-area-inset-right,0px));bottom:max(18px,env(safe-area-inset-bottom,0px));width:calc(var(--t) * var(--ar-fire-scale));height:calc(var(--t) * var(--ar-fire-scale));opacity:var(--ar-fire-alpha);border:4px solid #ffc83a;background:rgba(30,20,10,.62);box-shadow:0 0 14px rgba(255,200,58,.45)}
.ew-touch .ew-action-pad .ew-tbtn--hit svg{width:50%;height:50%}
.ew-touch .ew-tbtn--jump{--t:clamp(44px,12vmin,60px);right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 8px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + 56px)}
.ew-touch .ew-tbtn--crouch{--t:clamp(44px,12vmin,60px);right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 8px);bottom:max(18px,env(safe-area-inset-bottom,0px))}
.ew-touch .ew-tbtn--run{--t:clamp(44px,12vmin,60px);right:max(14px,env(safe-area-inset-right,0px));bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 8px)}
.ew-touch .ew-tbtn--use{--t:clamp(44px,12vmin,60px);right:calc(max(14px,env(safe-area-inset-right,0px)) + 68px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 12px)}
.ew-touch .ew-tbtn--view{--t:clamp(38px,10vmin,50px);right:calc(max(14px,env(safe-area-inset-right,0px)) + 138px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 36px)}
.ew-touch .ew-tbtn--hook{--t:clamp(38px,10vmin,50px);right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 76px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + 10px)}
.ew-touch .ew-tbtn--tether{--t:clamp(38px,10vmin,50px);right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 76px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + 62px)}
.ew-touch .ew-action-pad .ew-tbtn--more{--t:34px;right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 140px);bottom:max(18px,env(safe-area-inset-bottom,0px));top:auto;border-radius:12px;width:46px;height:34px}
.ew-touch .ew-more-pad{position:absolute;right:calc(max(14px,env(safe-area-inset-right,0px)) + clamp(78px,24vmin,118px) * var(--ar-fire-scale) + 140px);bottom:calc(max(18px,env(safe-area-inset-bottom,0px)) + 42px);display:none;flex-wrap:wrap-reverse;flex-direction:row;gap:6px;max-width:210px;justify-content:flex-end;pointer-events:none;z-index:5}
.ew-touch .ew-more-pad.open{display:flex}
.ew-touch .ew-more-pad .ew-tbtn{width:46px;height:46px;border-radius:12px;font-size:8px;pointer-events:auto}
@media(max-height:460px){.ew-touch .ew-action-pad .ew-tbtn--hit{--t:clamp(70px,26vmin,96px)}}
`;
