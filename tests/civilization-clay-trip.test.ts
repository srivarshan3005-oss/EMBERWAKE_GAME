import { describe, expect, it } from 'vitest';
import { WorldService } from '@/world/WorldService';
import { WildlifeSystem } from '@/civilization/wildlife';
import { CAMP_GRACE_DAYS, campShelter, worldRegionPort } from '@/civilization/worldRegions';
import { ResourceNodeManager } from '@/gameplay/resources/resourceNodes';
import { RESOURCE_NODE_DEFS } from '@/gameplay/data/nodes';

/** Animal attacks during a straight trip to the nearest clay bank, with a stripe cat kept beside the player. */
function trip(seed: number, day: number): { attacks: number; metres: number } {
  const world = new WorldService(undefined, seed);
  const nodes = new ResourceNodeManager(RESOURCE_NODE_DEFS, { has: () => true } as never, {
    getBiomeAt: (x, z) => world.getRegionAt(x, z) as never, getHeightAt: (x, z) => world.getHeightAt(x, z), isBuildable: () => true,
    getWaterKindAt: (x, z) => (world.isWater(x, z) ? 'fresh' : 'none'),
  }, { emit: () => {} } as never, seed);
  const camp = world.spawnPoint;
  nodes.populateArea({ minX: camp.x - 450, maxX: camp.x + 450, minZ: camp.z - 450, maxZ: camp.z + 450 });
  const far = (p: { x: number; z: number }) => Math.hypot(p.x - camp.x, p.z - camp.z);
  const bank = nodes.getNodesNear(camp, 450).filter((n) => n.defId === 'clay_bank').sort((a, b) => far(a.position) - far(b.position))[0]!;
  let attacks = 0;
  const player = { x: camp.x, y: 0, z: camp.z };
  const wildlife = new WildlifeSystem({
    world: { isWalkable: () => true, groundHeightAt: () => 0 }, regions: worldRegionPort(world),
    stockpile: { count: () => 0, remove: () => false, add: () => {} } as never,
    events: { emit: (name: string) => { if (name === 'wildlife:playerAttack') attacks++; } } as never,
    penCenter: () => ({ x: 0, y: 0, z: 0 }), playerPosition: () => player, sanctuary: () => campShelter(camp, day),
  }, { seed, populate: false });
  const [cat] = wildlife.spawn('stripe_cat', 'verdant_expanse', 1, { adult: true, at: { ...player } });
  const metres = far(bank.position);
  for (let walked = 0; walked <= metres; walked += 1) {
    player.x = camp.x + ((bank.position.x - camp.x) * walked) / metres;
    player.z = camp.z + ((bank.position.z - camp.z) * walked) / metres;
    Object.assign(cat!.position, { x: player.x + 1, z: player.z + 1 });
    wildlife.update(0.25);
  }
  return { attacks, metres: Math.round(metres) };
}

describe.each([1337, 42, 2024])('trip to clay, seed %i', (seed) => {
  it('is safe from animals for a new settler', () => {
    const { attacks, metres } = trip(seed, 0);
    expect(metres).toBeGreaterThan(200);
    expect(attacks).toBe(0);
  });
  it('is dangerous again once the grace days are over', () => {
    expect(trip(seed, CAMP_GRACE_DAYS).attacks).toBeGreaterThan(0);
  });
});
