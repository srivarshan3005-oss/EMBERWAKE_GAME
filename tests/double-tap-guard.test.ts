import { describe, expect, it } from 'vitest';
import { suppressesDoubleTap } from '../src/pwa/mobileShell';

const el = (tag: string) => ({ closest: (sel: string) => (sel.split(',').includes(tag) ? ({} as Element) : null) });

describe('double-tap zoom guard', () => {
  it('never cancels a quick tap on a control, so its click still fires', () => {
    for (const tag of ['button', 'a', 'input', '[role="button"]']) expect(suppressesDoubleTap(el(tag), 50), tag).toBe(false);
  });
  it('still cancels a quick second tap elsewhere', () => {
    expect(suppressesDoubleTap(el('div'), 50)).toBe(true);
    expect(suppressesDoubleTap(el('div'), 500)).toBe(false);
  });
});
