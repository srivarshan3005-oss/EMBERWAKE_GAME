import type { Interactable } from '@/shared/contracts/interaction';
import { E_TIER } from '@/interaction/priority';

export function statueInteractable(
  s: { id: string; position: { x: number; y: number; z: number }; reviving: number },
  radius: number,
  open: () => void,
): Interactable {
  return { id: `statue:${s.id}`, position: s.position, radius, prompt: s.reviving > 0 ? 'The sleeper is waking…' : 'Examine the petrified human', priority: E_TIER.sleeper, onInteract: open };
}
