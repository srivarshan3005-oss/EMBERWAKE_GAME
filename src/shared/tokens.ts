import { createToken } from '@/core/ServiceRegistry';
import type { IGameState, IUiService } from './contracts/game';
import type { IInputService } from './contracts/input';
import type { IInteractionService } from './contracts/interaction';
import type { IPlayerService } from './contracts/player';
import type { ISaveService } from './contracts/save';
import type { IWorldService } from './contracts/world';
import type { IInventoryService, INpcDirectory, IQuestService, IResearchService } from './contracts/extension';
import type { IAssetService, IAudioService, IGraphicsService, IPerformanceService, ISceneManager, ISettingsService } from './contracts/engine';
import type { IGameFlow, IProfileService } from './contracts/flow';
import type { IInputRouter } from './contracts/input';
import type { IMatchService } from './contracts/match';
import type { INavigationService } from './contracts/navigation';
import type { ICaveService } from './contracts/caves';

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
  InputRouter: createToken<IInputRouter>('input-router'),
  Flow: createToken<IGameFlow>('flow'),
  Match: createToken<IMatchService>('match'),
  Profile: createToken<IProfileService>('profile'),
  Settings: createToken<ISettingsService>('settings'),
  Assets: createToken<IAssetService>('assets'),
  Scenes: createToken<ISceneManager>('scenes'),
  Perf: createToken<IPerformanceService>('perf'),
  Graphics: createToken<IGraphicsService>('graphics'),
  Audio: createToken<IAudioService>('audio'),
  /** Walkability, A* pathfinding, line of sight and terrain raycasts (Team 1 foundation, additive). */
  Navigation: createToken<INavigationService>('navigation'),
  /** Deterministic cave sites and darkness queries (Team 1 foundation, additive). */
  Caves: createToken<ICaveService>('caves'),
  // --- Reserved: Claude 2 ---
  Inventory: createToken<IInventoryService>('inventory'),
  Research: createToken<IResearchService>('research'),
  // --- Reserved: Claude 3 ---
  Npcs: createToken<INpcDirectory>('npcs'),
  Quests: createToken<IQuestService>('quests'),
} as const;
