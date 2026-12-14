import type { EventBus } from '@/core/EventBus';
import type { GameSettings, ISettingsService, SettingsPatch } from '@/shared/contracts/engine';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';
import type { EngineSettingsStore} from './EngineSettingsStore';
import { sanitizeEngineSettings } from './EngineSettingsStore';
import type { SettingsStore} from './SettingsStore';
import { sanitizePlayerSettings } from './SettingsStore';

/** Single owner of player-facing settings. Validates patches, notifies listeners and persists locally. */
export class SettingsService implements ISettingsService {
  private current: GameSettings;

  constructor(
    private readonly player: SettingsStore,
    private readonly engine: EngineSettingsStore,
    private readonly events?: EventBus<GameEvents>,
  ) {
    this.current = Object.freeze({ ...player.load(), ...engine.load() });
  }

  get values(): Readonly<GameSettings> {
    return this.current;
  }

  update(patch: SettingsPatch): void {
    const before = this.current;
    const player = sanitizePlayerSettings(patch as Record<string, unknown>, before);
    const engine = sanitizeEngineSettings(
      { fpsCap: patch.fpsCap ?? before.fpsCap, adaptiveQuality: patch.adaptiveQuality ?? before.adaptiveQuality, audio: { ...before.audio, ...patch.audio } },
      before,
    );
    const next: GameSettings = Object.freeze({ ...player, ...engine });
    const keys: string[] = [];
    for (const key of Object.keys(next) as Array<keyof GameSettings>) {
      if (JSON.stringify(next[key]) !== JSON.stringify(before[key])) keys.push(key);
    }
    if (keys.length === 0) return;
    this.current = next;
    this.events?.emit('settings:changed', { keys });
  }

  persist(): boolean {
    const { fpsCap, adaptiveQuality, audio, ...player } = this.current;
    const savedPlayer = this.player.save(player);
    const savedEngine = this.engine.save({ fpsCap, adaptiveQuality, audio });
    return savedPlayer && savedEngine;
  }
}
