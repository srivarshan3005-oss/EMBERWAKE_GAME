/**
 * Connects NPC dialogue to the character face. Pure data and maths: no Three.js, no DOM.
 *
 * `expressionForDialogue` picks the face that goes with what a villager is saying (a hurt villager looks pained,
 * a friend's greeting is warm, a rival's is hard) and `speechDuration` says how long the lip-sync of a line runs,
 * so the expression can be held for exactly the length of the line. Both are cosmetic: the simulation, the
 * dialogue text and the relationship effects never depend on them.
 */
import type { ExpressionName } from './face';
import { lipSyncFromText } from './face';

export type DialogueBond = 'stranger' | 'acquaintance' | 'friend' | 'close' | 'rival';
export interface DialogueFaceChoice { readonly name: ExpressionName; readonly intensity: number }

/** Expression for a dialogue line, or null when the villager's own resting / need-driven face should stay. */
export function expressionForDialogue(topic: unknown, bond: unknown): DialogueFaceChoice | null {
  switch (topic) {
    case 'health': return { name: 'pain', intensity: 0.7 };
    case 'hunger': return { name: 'sad', intensity: 0.6 };
    case 'rest': return { name: 'tired', intensity: 0.85 };
    case 'social': return { name: 'sad', intensity: 0.4 };
    case 'greeting':
      if (bond === 'close') return { name: 'happy', intensity: 0.95 };
      if (bond === 'friend') return { name: 'happy', intensity: 0.8 };
      if (bond === 'acquaintance') return { name: 'happy', intensity: 0.4 };
      if (bond === 'rival') return { name: 'angry', intensity: 0.4 };
      return null;
    case 'time': return { name: 'tired', intensity: 0.35 };
    case 'mission': return { name: 'determined', intensity: 0.5 };
    case 'research': return { name: 'curious', intensity: 0.6 };
    case 'company': return { name: 'happy', intensity: 0.45 };
    default: return null;
  }
}

/** Characters per second used for both the lip-sync and the on-screen feed pacing. */
export const DIALOGUE_CHARS_PER_SECOND = 13;

/** Seconds the lip-sync of `text` takes at `charsPerSecond` (0 for empty text). */
export function speechDuration(text: string, charsPerSecond = DIALOGUE_CHARS_PER_SECOND): number {
  const frames = lipSyncFromText(text, charsPerSecond);
  return frames.length > 1 ? (frames[frames.length - 1]?.t ?? 0) : 0;
}
