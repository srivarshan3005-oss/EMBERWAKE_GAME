import { runtimeSettings } from '@/config/runtimeSettings';
import { EngineSettingsStore } from '@/game/EngineSettingsStore';
import { SettingsService } from '@/game/SettingsService';
import { SettingsStore } from '@/game/SettingsStore';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

function localStorageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined; // blocked storage (private mode, sandboxed iframe): settings simply do not persist
  }
}

/** Registers the settings service and applies the UI-level settings (interface size, reduced motion). */
export class SettingsModule implements GameModule {
  readonly id = 'settings';
  readonly dependsOn = ['ui', 'engine'] as const;
  private off: (() => void) | undefined;

  init(ctx: GameContext): void {
    const storage = localStorageOrUndefined();
    const service = new SettingsService(new SettingsStore(storage), new EngineSettingsStore(storage), ctx.events);
    ctx.services.register(Tokens.Settings, service);
    const root = ctx.services.get(Tokens.Ui).root;
    const applyUi = (): void => {
      const { uiScale, reducedMotion } = service.values;
      root.style.zoom = uiScale === 'small' ? '0.9' : uiScale === 'large' ? '1.1' : '1';
      root.classList.toggle('ew-reduced-motion', reducedMotion);
      runtimeSettings.reducedMotion = reducedMotion;
      runtimeSettings.cameraMotion = reducedMotion ? 0.25 : 1;
    };
    applyUi();
    this.off = ctx.events.on('settings:changed', applyUi);
  }

  dispose(): void {
    this.off?.();
  }
}
