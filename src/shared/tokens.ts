import { createToken } from '@/core/ServiceRegistry';
import type { IGameState, IUiService } from './contracts/game';
import type { IInputService } from './contracts/input';
import type { IInteractionService } from './contracts/interaction';
import type { IPlayerService } from './contracts/player';
import type { ISaveService } from './contracts/save';
import type { IWorldService } from './contracts/world';
import type { IInventoryService, INpcDirectory, IQuestService, IResearchService } from './contracts/extension';

/** Service tokens. Foundation services are registered by Claude 1's modules. */
export const Tokens = {
  // --- Foundation (Claude 1) ---
  Game: createToken<IGameState>('game'),
  Ui: createToken<IUiService>('ui'),
  Input: createToken<IInputService>('input'),
  Save: createToken<ISaveService>('save'),
  World: createToken<IWorldService>('world'),
  Player: createToken<IPlayerService>('player'),
  Interaction: createToken<IInteractionService>('interaction'),
  // --- Reserved: Claude 2 ---
  Inventory: createToken<IInventoryService>('inventory'),
  Research: createToken<IResearchService>('research'),
  // --- Reserved: Claude 3 ---
  Npcs: createToken<INpcDirectory>('npcs'),
  Quests: createToken<IQuestService>('quests'),
} as const;
