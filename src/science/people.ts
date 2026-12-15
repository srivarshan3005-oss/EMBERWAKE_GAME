import type { JobId, SkillId, SpawnOptions, Villager } from '@/civilization/types';
import { addXp, efficiency, skillLevel } from '@/civilization/skills';
import { SPECIALTY_INFO, type SleeperSite } from './revival';

/** The slice of the civilization VillagerManager that science needs. */
export interface VillagerPort {
  list(): Villager[];
  get(id: string): Villager | undefined;
  spawnVillager(opts: SpawnOptions): Villager;
}

/** Story ids of revived people are namespaced so they can never collide with scripted companions. */
export const revivedStoryId = (siteId: string): string => `revived_${siteId}`;

/** Starting skill XP of a revived specialist (about level 4 in their field). */
export const SPECIALIST_XP = 200;

/** Turns a woken sleeper into a real, persistent villager with their specialty trained. */
export function spawnRevivedVillager(v: VillagerPort, site: SleeperSite, at: { x: number; y: number; z: number }): string {
  const existing = site.villagerId ? v.get(site.villagerId) : v.list().find((x) => x.storyId === revivedStoryId(site.id));
  if (existing) return existing.id; // never duplicate a person (e.g. a repeated event after loading)
  const info = SPECIALTY_INFO[site.specialty];
  const villager = v.spawnVillager({ name: site.name, position: { x: at.x + 2, y: at.y, z: at.z + 2 }, job: info.job as JobId, storyId: revivedStoryId(site.id) });
  addXp(villager, info.skill as SkillId, SPECIALIST_XP);
  return villager.id;
}

export function healerSkill(v: VillagerPort): number {
  return v.list().reduce((m, x) => Math.max(m, skillLevel(x, 'medicine') - 1), 0);
}

/** Skilled crews run machines faster, capped so villagers support rather than replace research. */
export function operatorBonus(v: VillagerPort): number {
  const crew = v.list().filter((x) => x.job === 'craftsman' || x.job === 'builder');
  if (!crew.length) return 1;
  const mean = crew.reduce((a, x) => a + efficiency(Math.max(skillLevel(x, 'crafting'), skillLevel(x, 'building'))) - 1, 0) / crew.length;
  return 1 + Math.min(0.4, 0.5 * mean);
}

export function awardTeamXp(v: VillagerPort, skill: 'crafting' | 'medicine' | 'building', xp: number): void {
  for (const x of v.list()) addXp(x, skill, xp);
}

/** True while the revived person is still part of the settlement. */
export function isPresent(v: VillagerPort, site: SleeperSite): boolean {
  return !!site.villagerId && !!v.get(site.villagerId);
}
