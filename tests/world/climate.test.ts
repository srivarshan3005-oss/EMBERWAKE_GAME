import { describe, expect, it } from 'vitest';
import { ClimateSystem, type ClimateWorld } from '@/world/ClimateSystem';

function makeClimate(seed = 42) {
  const clock = {
    day: 12, hour: 9, dayLengthSeconds: 1200, daylight: 1, isNight: false,
    setHour(hour: number) { this.hour = hour; },
  };
  let water = false;
  const world: ClimateWorld = {
    seed, clock,
    getRegionAt: () => 'verdant_expanse',
    getBiomeAt: () => 'rainforest',
    isWater: () => water,
  };
  return { system: new ClimateSystem(world), clock, setWater: (next: boolean) => { water = next; } };
}

describe('ClimateSystem', () => {
  it('produces deterministic weather for a seed, location and time window', () => {
    const a = makeClimate(123);
    const b = makeClimate(123);
    const pos = { x: 120, y: 10, z: -40 };
    expect(a.system.getAt(pos)).toEqual(b.system.getAt(pos));
    expect(a.system.getAt(pos, 6)).toEqual(b.system.getAt(pos, 6));
  });

  it('provides bounded regional forecasts in six-hour windows', () => {
    const { system } = makeClimate();
    const forecast = system.forecast({ x: 0, y: 0, z: 0 }, 4);
    expect(forecast).toHaveLength(4);
    expect(forecast[0]?.hour).toBe(15);
    expect(forecast.every((entry) => entry.temperatureC >= -30 && entry.temperatureC <= 55)).toBe(true);
    expect(system.forecast({ x: 0, y: 0, z: 0 }, 99)).toHaveLength(8);
  });

  it('reduces soil moisture loss close to surface water', () => {
    const climate = makeClimate(9);
    const pos = { x: 0, y: 0, z: 0 };
    const exposed = climate.system.soilMoistureDrainMultiplier(pos);
    climate.setWater(true);
    const sheltered = climate.system.soilMoistureDrainMultiplier(pos);
    expect(sheltered).toBeLessThan(exposed);
  });

  it('reports rain as a gameplay boolean and assigns non-negative rainfall', () => {
    const climate = makeClimate(777);
    const snapshot = climate.system.getAt({ x: 0, y: 0, z: 0 });
    expect(snapshot.isRaining).toBe(snapshot.weather === 'rain' || snapshot.weather === 'storm');
    expect(snapshot.rainfallMmPerHour).toBeGreaterThanOrEqual(0);
    expect(snapshot.relativeHumidityPct).toBeGreaterThanOrEqual(18);
    expect(snapshot.relativeHumidityPct).toBeLessThanOrEqual(100);
  });
});
