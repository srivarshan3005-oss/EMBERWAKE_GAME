import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { IPlayerService } from '@/shared/contracts/player';
import { Tokens } from '@/shared/tokens';

/** Camera keyframe for the original "The World Remembers" opening sequence. */
interface Shot {
  at: number;
  camera: THREE.Vector3;
  focus: THREE.Vector3;
  caption: string;
}

const SHOTS: readonly Shot[] = [
  {
    at: 0,
    camera: new THREE.Vector3(-34, 27, 42),
    focus: new THREE.Vector3(0, 2, 0),
    caption: 'THE WORLD WENT QUIET',
  },
  {
    at: 4.1,
    camera: new THREE.Vector3(-11, 17, 29),
    focus: new THREE.Vector3(0, 5, -13),
    caption: 'CITIES FADED. THE WILD RETURNED.',
  },
  {
    at: 8.5,
    camera: new THREE.Vector3(10.5, 7.4, -8),
    focus: new THREE.Vector3(0, 1.45, 0),
    caption: 'ONE HUMAN LIFE AWAKENS.',
  },
  {
    at: 12.7,
    camera: new THREE.Vector3(0, 4.2, 8.5),
    focus: new THREE.Vector3(0, 1.2, 0),
    caption: 'KNOWLEDGE WILL BECOME THE SPARK.',
  },
  {
    at: 18,
    camera: new THREE.Vector3(0, 3.9, 7.3),
    focus: new THREE.Vector3(0, 1.22, 0),
    caption: 'EMBERWAKE',
  },
];

const DURATION = 18;

/**
 * First-new-game cinematic. It temporarily owns the camera and locks player controls,
 * then hands the camera back to the existing CameraRig. It does not pause or replace
 * the simulation and can always be skipped.
 */
export class CinematicIntroModule implements GameModule {
  readonly id = 'cinematic-intro';
  readonly dependsOn = ['world-atmosphere', 'player', 'flow'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private active = false;
  private elapsed = 0;
  private previousInputEnabled = true;
  private originalFov = 70;
  private origin = new THREE.Vector3();
  private overlay!: HTMLDivElement;
  private caption!: HTMLDivElement;
  private skip!: HTMLButtonElement;
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.repeat) return;
    if (event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.finish();
    }
  };

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.buildOverlay();
    ctx.events.on('game:started', ({ isNew, mode }) => {
      if (isNew && mode !== 'battleRoyale') this.start();
    });
    ctx.events.on('game:phaseChanged', ({ to }) => {
      if (this.active && to !== 'playing') this.finish();
    });
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
  }

  update(frame: FrameInfo): void {
    if (!this.active) return;
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') {
      this.finish();
      return;
    }
    // Drain accumulated pointer deltas while the camera is under cinematic control.
    const input = this.ctx.services.get(Tokens.Input);
    input.consumeLook();
    input.consumeZoom();
    this.elapsed += frame.dt;
    this.applyShot(this.elapsed);
    if (this.elapsed >= DURATION) this.finish();
  }

  dispose(): void {
    if (this.active) this.finish();
    window.removeEventListener('keydown', this.onKeyDown);
    this.overlay?.remove();
  }

  private buildOverlay(): void {
    const root = this.ctx.services.get(Tokens.Ui).root;
    const style = document.createElement('style');
    style.dataset.emberwakeCinematic = 'true';
    style.textContent = `
      .ew-cinema{position:absolute;inset:0;z-index:30;display:none;opacity:0;pointer-events:none;
        background:linear-gradient(180deg,rgba(4,7,9,.18),transparent 32%,transparent 68%,rgba(4,7,9,.38));
        transition:opacity 900ms ease}
      .ew-cinema.active{display:block;opacity:1}
      .ew-cinema-bar{position:absolute;left:0;right:0;height:0;background:#050708;transition:height 900ms cubic-bezier(.2,.75,.2,1)}
      .ew-cinema-bar.top{top:0}.ew-cinema-bar.bottom{bottom:0}
      .ew-cinema.active .ew-cinema-bar{height:8.5vh;min-height:34px}
      .ew-cinema-caption{position:absolute;left:7vw;right:7vw;bottom:17vh;text-align:center;
        color:#f2e8d6;font:600 clamp(13px,2vw,20px)/1.5 system-ui;letter-spacing:.34em;
        text-shadow:0 2px 22px #000;opacity:0;transform:translateY(10px);transition:opacity 700ms,transform 700ms}
      .ew-cinema-caption.show{opacity:1;transform:none}
      .ew-cinema-caption strong{display:block;color:#f0b47f;font:800 clamp(25px,5.4vw,64px)/1.1 system-ui;letter-spacing:.18em;margin-top:9px}
      .ew-cinema-skip{position:absolute;right:26px;top:calc(8.5vh + 15px);pointer-events:auto;min-height:38px;
        padding:8px 15px;border:1px solid rgba(244,221,186,.48);border-radius:4px;
        color:#f5e9d7;background:rgba(8,12,13,.55);font:600 12px system-ui;letter-spacing:.16em;cursor:pointer}
      .ew-cinema-skip:hover,.ew-cinema-skip:focus-visible{background:rgba(194,125,73,.32);outline:2px solid rgba(244,221,186,.45)}
      @media(prefers-reduced-motion:reduce){.ew-cinema,.ew-cinema-bar,.ew-cinema-caption{transition:none}}
    `;
    document.head.appendChild(style);

    this.overlay = document.createElement('div');
    this.overlay.className = 'ew-cinema';
    const top = document.createElement('div'); top.className = 'ew-cinema-bar top';
    const bottom = document.createElement('div'); bottom.className = 'ew-cinema-bar bottom';
    this.caption = document.createElement('div');
    this.caption.className = 'ew-cinema-caption';
    this.skip = document.createElement('button');
    this.skip.className = 'ew-cinema-skip';
    this.skip.type = 'button';
    this.skip.textContent = 'SKIP INTRO · F';
    this.skip.addEventListener('click', () => this.finish());
    this.overlay.append(top, bottom, this.caption, this.skip);
    root.appendChild(this.overlay);
  }

  private start(): void {
    const player = this.ctx.services.get(Tokens.Player) as IPlayerService;
    const point = player.position;
    this.origin.set(point.x, point.y, point.z);
    this.elapsed = 0;
    this.active = true;
    this.originalFov = this.ctx.render.camera.fov;
    this.ctx.render.camera.fov = 49;
    this.ctx.render.camera.updateProjectionMatrix();
    const input = this.ctx.services.get(Tokens.Input);
    this.previousInputEnabled = input.gameplayEnabled;
    input.setGameplayEnabled(false);
    player.lockControls('cinematic-intro');
    this.overlay.style.display = 'block';
    requestAnimationFrame(() => this.overlay.classList.add('active'));
    this.applyShot(0);
  }

  private applyShot(time: number): void {
    const camera = this.ctx.render.camera;
    let from = SHOTS[0]!;
    let to = SHOTS[SHOTS.length - 1]!;
    for (let i = 0; i < SHOTS.length - 1; i++) {
      const a = SHOTS[i]!;
      const b = SHOTS[i + 1]!;
      if (time >= a.at && time <= b.at) { from = a; to = b; break; }
    }
    const span = Math.max(0.001, to.at - from.at);
    const raw = Math.max(0, Math.min(1, (time - from.at) / span));
    const t = raw * raw * (3 - 2 * raw);
    const cameraPosition = from.camera.clone().lerp(to.camera, t).add(this.origin);
    const focus = from.focus.clone().lerp(to.focus, t).add(this.origin);
    camera.position.copy(cameraPosition);
    camera.lookAt(focus);

    if (time < 3.7) this.setCaption('THE WORLD WENT QUIET');
    else if (time < 8.1) this.setCaption('CITIES FADED. THE WILD RETURNED.');
    else if (time < 12.3) this.setCaption('ONE HUMAN LIFE AWAKENS.');
    else if (time < 15.7) this.setCaption('KNOWLEDGE WILL BECOME THE SPARK.');
    else this.setCaption('THE AGE OF EMBERWAKE', true);
  }

  private setCaption(text: string, title = false): void {
    const value = title ? `${text}<strong>EMBERWAKE</strong>` : text;
    if (this.caption.dataset.caption === value) return;
    this.caption.dataset.caption = value;
    this.caption.replaceChildren();
    if (title) {
      const eyebrow = document.createElement('span');
      eyebrow.textContent = 'THE WORLD REMEMBERS';
      this.caption.appendChild(eyebrow);
      const strong = document.createElement('strong');
      strong.textContent = 'EMBERWAKE';
      this.caption.appendChild(strong);
    } else {
      this.caption.textContent = text;
    }
    this.caption.classList.add('show');
  }

  private finish(): void {
    if (!this.active) return;
    this.active = false;
    const player = this.ctx.services.get(Tokens.Player) as IPlayerService;
    player.unlockControls('cinematic-intro');
    this.ctx.render.camera.fov = this.originalFov;
    this.ctx.render.camera.updateProjectionMatrix();
    this.ctx.services.get(Tokens.Input).setGameplayEnabled(this.previousInputEnabled);
    const rig = (player as unknown as { rig?: { yaw: number; pitch: number } }).rig;
    if (rig) { rig.yaw = 0; rig.pitch = 0.15; }
    this.overlay.classList.remove('active');
    this.caption.classList.remove('show');
    window.setTimeout(() => {
      if (!this.active) this.overlay.style.display = 'none';
    }, 950);
  }
}
