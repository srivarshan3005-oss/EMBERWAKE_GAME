import type { Door, Structure } from '@/world/StructureLayer';
import type { RegionId } from '@/shared/types';

export type SiteKind =
  | 'city'
  | 'town'
  | 'village'
  | 'farm'
  | 'industrial'
  | 'research'
  | 'airport'
  | 'harbor'
  | 'abandoned'
  | 'landmark'
  | 'hidden';

export type ArchStyle = 'modern' | 'residential' | 'industrial' | 'abandoned' | 'research' | 'rural' | 'harbor' | 'airport' | 'ruin';

export type LootTier = 1 | 2 | 3;
export type LootKind = 'floor' | 'shelf' | 'crate' | 'locker' | 'roof' | 'hidden';

export interface LootPoint {
  readonly id: string;
  readonly siteId: string;
  readonly kind: LootKind;
  readonly tier: LootTier;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface BuildingSpec {
  readonly id: string;
  readonly style: ArchStyle;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  /** Ground-floor level (shell floor / block base). */
  readonly baseY: number;
  /** Visual height above baseY (can exceed the collision height of an enterable shell). */
  readonly height: number;
  readonly roof: 'flat' | 'gable' | 'parapet' | 'none';
  readonly enterable: boolean;
  readonly doors: readonly Door[];
  /** Palette index within the style palette. */
  readonly palette: number;
  /** Roof/upper mass hides when the player is inside an enterable shell. */
  readonly windows: boolean;
  readonly damaged: boolean;
  /** Exterior access ramp up to a walkable roof (rooftop buildings only). */
  readonly ramp?: { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number; readonly axis: 'x' | 'z'; readonly dir: 1 | -1 };
}

export interface PropSpec {
  readonly kind: 'crate' | 'barrier' | 'container' | 'lamp' | 'tank' | 'tower' | 'hangar_door' | 'runway' | 'pier' | 'crane' | 'fuel' | 'silo' | 'wreck' | 'sign' | 'wedge' | 'stone' | 'tent' | 'field' | 'bridge_rail';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly rot: number;
  readonly color: number;
  readonly emissive?: boolean;
}

export interface Site {
  readonly id: string;
  readonly kind: SiteKind;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  /** Flattened pad radius. */
  readonly radius: number;
  readonly style: ArchStyle;
  readonly region: RegionId;
  readonly tier: LootTier;
  /** Hidden sites are revealed on the map only after the player gets close. */
  readonly hidden: boolean;
  /** Good place to land with the parachute. */
  readonly dropZone: boolean;
  readonly buildings: readonly BuildingSpec[];
  readonly props: readonly PropSpec[];
  readonly loot: readonly LootPoint[];
  readonly blurb: string;
}

export interface RoadPath {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly paved: boolean;
  readonly halfWidth: number;
  readonly points: ReadonlyArray<{ readonly x: number; readonly z: number }>;
}

export interface BridgeSpan {
  readonly id: string;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly halfWidth: number;
}

export interface BattleLayout {
  readonly seed: number;
  readonly sites: readonly Site[];
  readonly roads: readonly RoadPath[];
  readonly bridges: readonly BridgeSpan[];
  readonly structures: readonly Structure[];
  readonly spawnPoints: ReadonlyArray<{ readonly x: number; readonly z: number; readonly siteId: string }>;
}
