import type { Interactable } from '@/shared/contracts/interaction';
import { ADJACENT_SLEEPER_M, E_TIER } from '@/interaction/priority';

export function statueInteractable(
  s: { id: string; position: { x: number; y: number; z: number }; reviving: number },
  radius: number,
  open: () => void,
  from: { x: number; z: number },
): Interactable {
  return { id: `statue:${s.id}`, position: s.position, radius, prompt: s.reviving > 0 ? 'The sleeper is waking…' : 'Examine the petrified human', priority: Math.hypot(s.position.x - from.x, s.position.z - from.z) <= ADJACENT_SLEEPER_M ? E_TIER.adjacentSleeper : E_TIER.sleeper, onInteract: open };
}
