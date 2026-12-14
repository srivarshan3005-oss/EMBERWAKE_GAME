import { hash2 } from '@/core/Rng';
import type { BiomeId, RegionId, Vec3 } from '@/shared/types';
import type { IWorldClock } from '@/shared/contracts/world';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';
export type ClimateSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export interface ClimateSnapshot {
  readonly day: number;
  readonly hour: number;
  readonly season: ClimateSeason;
  readonly region: RegionId;
  readonly biome: BiomeId;
  readonly weather: WeatherKind;
  readonly temperatureC: number;
  readonly relativeHumidityPct: number;
  readonly cloudCoverPct: number;
  readonly rainfallMmPerHour: number;
  readonly windSpeedMps: number;
  readonly windDirectionDeg: number;
  readonly isRaining: boolean;
  readonly severe: boolean;
}

export interface ClimateWorld {
  readonly seed: number;
  readonly clock: IWorldClock;
  getRegionAt(x: number, z: number): RegionId;
  getBiomeAt(x: number, z: number): BiomeId;
  isWater(x: number, z: number): boolean;
}

const SEASON_TEMPERATURE: Record<ClimateSeason, number> = { spring: 2, summer: 8, autumn: 0, winter: -8 };
const BIOME_TEMPERATURE: Record<BiomeId, number> = {
  rainforest: 24, highland: 10, alpine: 2, fertile_valley: 19, riverbank: 21,
  beach: 23, shallows: 22, deep_water: 16, grassland: 18, wetland: 22, ruins: 17, desert: 31,
};
const BIOME_RAIN_CHANCE: Record<BiomeId, number> = {
  rainforest: 0.56, highland: 0.32, alpine: 0.34, fertile_valley: 0.38, riverbank: 0.45,
  beach: 0.34, shallows: 0.30, deep_water: 0.32, grassland: 0.25, wetland: 0.60, ruins: 0.18, desert: 0.04,
};
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

function regionSalt(region: RegionId): number {
  let h = 2166136261;
  for (let i = 0; i < region.length; i++) h = Math.imul(h ^ region.charCodeAt(i), 16777619);
  return h >>> 0;
}

function seasonAt(day: number): ClimateSeason {
  const dayOfYear = ((Math.max(1, day) - 1) % 40 + 40) % 40;
  return (['spring', 'summer', 'autumn', 'winter'] as const)[Math.floor(dayOfYear / 10)] ?? 'spring';
}

/**
 * Deterministic regional climate model for gameplay. Weather changes in six-hour windows,
 * while temperature and sun exposure vary smoothly through the day. It is intentionally a
 * game-scale model, not a meteorological forecast.
 */
export class ClimateSystem {
  constructor(private readonly world: ClimateWorld) {}

  getAt(position: Vec3, hoursAhead = 0): ClimateSnapshot {
    const totalHours = (this.world.clock.day - 1) * 24 + this.world.clock.hour + hoursAhead;
    const day = Math.max(1, Math.floor(totalHours / 24) + 1);
    const hour = ((totalHours % 24) + 24) % 24;
    const season = seasonAt(day);
    const region = this.world.getRegionAt(position.x, position.z);
    const biome = this.world.getBiomeAt(position.x, position.z);
    const window = Math.floor(hour / 6);
    const random = hash2(this.world.seed ^ regionSalt(region), day, window) / 0x1_0000_0000;
    const rainChance = clamp(BIOME_RAIN_CHANCE[biome] + (season === 'spring' ? 0.08 : season === 'summer' ? -0.12 : season === 'autumn' ? 0.03 : -0.02), 0.05, 0.78);
    const stormRoll = hash2(this.world.seed ^ regionSalt(region) ^ 0x51ed270b, day, window) / 0x1_0000_0000;
    const fogRoll = hash2(this.world.seed ^ regionSalt(region) ^ 0x4cf5ad43, day, window) / 0x1_0000_0000;

    let weather: WeatherKind;
    if (random < rainChance) weather = stormRoll > (biome === 'highland' || biome === 'beach' || biome === 'alpine' ? 0.78 : 0.91) ? 'storm' : 'rain';
    else if (fogRoll < (biome === 'wetland' || biome === 'riverbank' || biome === 'rainforest' ? 0.20 : 0.07)) weather = 'fog';
    else if (random < rainChance + 0.38) weather = 'cloudy';
    else weather = 'clear';

    const dailyWave = Math.cos(((hour - 14) / 12) * Math.PI);
    const seasonal = SEASON_TEMPERATURE[season];
    const weatherCooling = weather === 'storm' ? 5 : weather === 'rain' ? 3 : weather === 'cloudy' || weather === 'fog' ? 1 : 0;
    const altitudeCooling = (biome === 'alpine' ? 4 : biome === 'highland' ? 2 : 0);
    const temperatureC = Number((BIOME_TEMPERATURE[biome] + seasonal + dailyWave * 5 - weatherCooling - altitudeCooling).toFixed(1));
    const humidityBase = biome === 'wetland' || biome === 'rainforest' ? 78 : biome === 'riverbank' || biome === 'shallows' ? 68 : biome === 'alpine' ? 48 : 52;
    const relativeHumidityPct = Math.round(clamp(humidityBase + (season === 'summer' ? -12 : season === 'winter' ? 5 : 0) + (weather === 'rain' ? 18 : weather === 'storm' ? 25 : weather === 'fog' ? 22 : weather === 'clear' ? -10 : 5), 18, 100));
    const cloudCoverPct = Math.round(weather === 'clear' ? 8 + random * 15 : weather === 'cloudy' ? 55 + random * 30 : weather === 'fog' ? 70 : weather === 'rain' ? 82 + random * 12 : 94 + random * 6);
    const coastal = biome === 'beach' || biome === 'shallows' || biome === 'deep_water';
    const windSpeedMps = Number(clamp((coastal ? 5 : biome === 'alpine' || biome === 'highland' ? 6 : 2.2) + stormRoll * (weather === 'storm' ? 19 : weather === 'rain' ? 7 : 4), 0.2, 28).toFixed(1));
    const rainfallMmPerHour = weather === 'storm' ? Number((3.5 + random * 7).toFixed(1)) : weather === 'rain' ? Number((0.8 + random * 3.2).toFixed(1)) : 0;
    return {
      day, hour, season, region, biome, weather, temperatureC, relativeHumidityPct, cloudCoverPct,
      rainfallMmPerHour, windSpeedMps,
      windDirectionDeg: Math.round((hash2(this.world.seed ^ 0x27d4eb2d, day, window) / 0x1_0000_0000) * 360),
      isRaining: weather === 'rain' || weather === 'storm',
      severe: weather === 'storm' && (windSpeedMps >= 17 || rainfallMmPerHour >= 7),
    };
  }

  forecast(position: Vec3, periods = 4): ClimateSnapshot[] {
    const count = Math.max(0, Math.min(8, Math.floor(periods)));
    return Array.from({ length: count }, (_, i) => this.getAt(position, (i + 1) * 6));
  }

  /** Soil water loss multiplier; 1 is baseline, below 1 conserves moisture. */
  soilMoistureDrainMultiplier(position: Vec3): number {
    const current = this.getAt(position);
    const adjacentWater = [[16, 0], [-16, 0], [0, 16], [0, -16], [32, 0], [-32, 0], [0, 32], [0, -32]]
      .some(([dx, dz]) => this.world.isWater(position.x + (dx ?? 0), position.z + (dz ?? 0)));
    const heatLoss = Math.max(0, current.temperatureC - 18) * 0.018;
    const windLoss = current.windSpeedMps * 0.007;
    const humidityRetention = (current.relativeHumidityPct - 50) * 0.0025;
    const rainRetention = current.isRaining ? 0.35 : 0;
    const waterRetention = adjacentWater ? 0.18 : 0;
    return Number(clamp(1 + heatLoss + windLoss - humidityRetention - rainRetention - waterRetention, 0.45, 1.8).toFixed(3));
  }
}
