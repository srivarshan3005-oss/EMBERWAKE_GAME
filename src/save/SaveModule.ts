import { IndexedDbSaveStorage } from './IndexedDbSaveStorage';
import { MemorySaveStorage } from './MemorySaveStorage';
import { SaveManager } from './SaveManager';
import type { SaveStorage } from '@/shared/contracts/save';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

const AUTOSAVE_SECONDS = 60;

export function createSaveStorage(): SaveStorage {
  try {
    if (typeof indexedDB !== 'undefined') return new IndexedDbSaveStorage();
  } catch {
    /* fall through */
  }
  return new MemorySaveStorage();
}

export class SaveModule implements GameModule {
  readonly id = 'save';
  private timer = 0;
  private manager!: SaveManager;

  constructor(private readonly storage: SaveStorage = createSaveStorage()) {}

  init(ctx: GameContext): void {
    this.manager = new SaveManager(this.storage, ctx.events, ctx.log.child('save'));
    ctx.services.register(Tokens.Save, this.manager);
  }

  update(frame: { dt: number }): void {
    if (frame.dt === 0) return;
    this.timer += frame.dt;
    if (this.timer >= AUTOSAVE_SECONDS) {
      this.timer = 0;
      void this.manager.save(undefined, 'auto');
    }
  }
}
