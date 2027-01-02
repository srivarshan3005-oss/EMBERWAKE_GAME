import { describe, expect, it } from 'vitest';
import { RegionLayout } from '../../src/civilization/regions';
import { SPECIES } from '../../src/civilization/species';
import { WildlifeSystem } from '../../src/civilization/wildlife';
import type { EventPort, StockpilePort } from '../../src/civilization/ports';

describe('predator escape balance', () => {
  it('lets a sprinting survivor break stripe-cat pursuit after a close-range strike', () => {
    let player = { x: 260, y: 0, z: -180 };
    const attacks: number[] = [];
    const events = {
      emit(type: string, payload: unknown) {
        if (type === 'wildlife:playerAttack') attacks.push((payload as { damage: number }).damage);
      },
    } as unknown as EventPort;
    const stockpile: StockpilePort = { count: () => 0, add: () => undefined, remove: () => true };
    const catSpecies = SPECIES.find((species) => species.id === 'stripe_cat');
    if (!catSpecies) throw new Error('stripe_cat species definition is missing');

    const wildlife = new WildlifeSystem({
      world: { isWalkable: () => true, groundHeightAt: () => 0 },
      regions: new RegionLayout(),
      stockpile,
      events,
      penCenter: () => ({ x: 0, y: 0, z: 0 }),
      playerPosition: () => player,
      sanctuary: () => ({ x: 0, z: 0, radius: 110 }),
    }, { seed: 1337, dayLengthSeconds: 600, stepSeconds: 0.1, populate: false, species: [catSpecies] });
    wildlife.stealth = 1.3; // the real character system increases detection range while sprinting
    const cat = wildlife.spawn('stripe_cat', 'verdant_expanse', 1, { adult: true, at: { x: 261.2, y: 0, z: -180 } })[0];
    if (!cat) throw new Error('failed to spawn test stripe cat');
    cat.position = { x: 261.2, y: 0, z: -180 };

    wildlife.stepAll(0.1);
    expect(attacks).toEqual([18]);

    let distance = Math.hypot(cat.position.x - player.x, cat.position.z - player.z);
    for (let step = 1; step <= 200 && distance <= catSpecies.aggression * wildlife.stealth; step++) {
      player = { x: 260 - step * 0.78, y: 0, z: -180 }; // 7.8 m/s sprint, matching PlayerMotor
      wildlife.stepAll(0.1);
      distance = Math.hypot(cat.position.x - player.x, cat.position.z - player.z);
    }

    expect(distance).toBeGreaterThan(catSpecies.aggression * wildlife.stealth);
    expect(attacks).toEqual([18]); // no repeated hits while the player is sprinting away
  });
});
