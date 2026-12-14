import * as THREE from 'three';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { AudioService, BUILT_IN_SYNTHS } from './AudioService';
import '@/shared/contracts/engineEvents';

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

/**
 * Registers the audio mixer. The AudioContext is created on the first user gesture (browser autoplay
 * policy), the mix follows the saved settings, and playback suspends while the tab is hidden.
 */
export class AudioModule implements GameModule {
  readonly id = 'audio';
  readonly dependsOn = ['settings', 'engine'] as const;
  readonly optional = true;
  private ctx!: GameContext;
  private audio!: AudioService;
  private readonly cleanups: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.audio = new AudioService({
      assets: ctx.services.tryGet(Tokens.Assets),
      log: ctx.log.child('audio'),
      onUnlocked: () => ctx.events.emit('audio:unlocked', {}),
    });
    ctx.services.register(Tokens.Audio, this.audio);
    for (const [id, spec] of Object.entries(BUILT_IN_SYNTHS)) this.audio.registerSynth(id, spec);

    const settings = ctx.services.get(Tokens.Settings);
    const applyMix = (): void => {
      const { audio } = settings.values;
      for (const bus of ['master', 'music', 'sfx', 'ui', 'voice'] as const) this.audio.setBusVolume(bus, audio[bus]);
      this.audio.setMuted(audio.muted);
    };
    applyMix();
    this.cleanups.push(ctx.events.on('settings:changed', ({ keys }) => keys.includes('audio') && applyMix()));

    const unlock = (): void => {
      void this.audio.unlock().then((ok) => {
        if (ok) for (const g of GESTURES) window.removeEventListener(g, unlock);
      });
    };
    for (const g of GESTURES) window.addEventListener(g, unlock, { passive: true });
    this.cleanups.push(() => GESTURES.forEach((g) => window.removeEventListener(g, unlock)));

    const onVisibility = (): void => void (document.hidden ? this.audio.suspend() : this.audio.resume());
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }

  update(_frame: FrameInfo): void {
    if (!this.audio.unlocked) return;
    const cam = this.ctx.render.camera;
    const dir = cam.getWorldDirection(DIRECTION);
    this.audio.setListener(cam.position, Math.atan2(-dir.x, -dir.z));
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.audio.dispose();
  }
}

const DIRECTION = new THREE.Vector3();
