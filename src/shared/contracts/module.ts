import type * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { Logger } from '@/core/Logger';
import type { ServiceRegistry } from '@/core/ServiceRegistry';
import type { GameEvents } from '../events';

export interface GameConfig {
  readonly quality: 'low' | 'medium' | 'high';
  readonly viewDistanceChunks: number;
  readonly maxPixelRatio: number;
  readonly shadows: boolean;
  readonly debug: boolean;
  /** Frame cap while playing. 0 / undefined = display refresh rate. */
  readonly fpsCap?: number;
  /** Let the engine lower render resolution / quality tier when the framerate drops. */
  readonly adaptiveQuality?: boolean;
}

export interface RenderContext {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
}

export interface GameContext {
  readonly services: ServiceRegistry;
  readonly events: EventBus<GameEvents>;
  readonly log: Logger;
  readonly render: RenderContext;
  readonly config: GameConfig;
}

export interface FrameInfo {
  /** Gameplay delta in seconds. 0 while the game is not in the 'playing' phase. */
  readonly dt: number;
  /** Real elapsed delta in seconds (always advances). */
  readonly realDt: number;
  /** Real seconds since start. */
  readonly time: number;
  /** Fixed-step interpolation factor in [0, 1): how far between the last two fixed steps we are. */
  readonly alpha: number;
}

/**
 * Every system is a GameModule. Register with `game.addModule()` in src/modules.ts.
 * Initialization is ordered by `dependsOn`; disposal runs in reverse order.
 */
export interface GameModule {
  readonly id: string;
  readonly dependsOn?: readonly string[];
  /**
   * Optional modules never block offline play: if one fails to initialize (or one of its dependencies
   * did) the game starts without it and reports `engine:moduleFailed`. Required modules abort startup.
   */
  readonly optional?: boolean;
  /** Register services, subscribe to events, build scene objects. */
  init(ctx: GameContext): void | Promise<void>;
  /** Fixed 60 Hz simulation step. Not called while not playing. Put gameplay logic here. */
  fixedUpdate?(dt: number): void;
  /** Once per rendered frame, before render. Use for visuals/UI/interpolation. */
  update?(frame: FrameInfo): void;
  /** After every module's update and before render. Used for end-of-frame bookkeeping (e.g. clearing input edges). */
  lateUpdate?(frame: FrameInfo): void;
  dispose?(): void;
}
