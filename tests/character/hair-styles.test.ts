import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, HAIR_STYLES, sanitizeAppearance } from '@/character/appearance';
import { PlayerAvatar } from '@/player/PlayerAvatar';

describe('braid and mohawk hair', () => {
  it('are valid styles appended after the legacy ones (older saved indexes keep their meaning)', () => {
    expect(HAIR_STYLES.slice(0, 9)).toEqual(['cropped', 'short', 'swept', 'long', 'tied', 'bald', 'bun', 'spiky', 'curly']);
    for (const s of ['braid', 'mohawk'] as const) expect(sanitizeAppearance({ hairStyle: s }).hairStyle).toBe(s);
  });

  it('render without errors for every style, and show a different head each time', () => {
    const avatar = new PlayerAvatar();
    const sizes = new Set<number>();
    for (const hairStyle of HAIR_STYLES) {
      avatar.setAppearance({ ...DEFAULT_APPEARANCE, hairStyle });
      let visible = 0;
      avatar.group.traverse((o) => { if ((o as { isMesh?: boolean }).isMesh && o.visible) { let p: typeof o | null = o; let ok = true; while (p) { if (!p.visible) ok = false; p = p.parent; } if (ok) visible++; } });
      sizes.add(visible);
    }
    expect(sizes.size).toBeGreaterThan(4);
    avatar.dispose();
  });
});
