import { describe, expect, it } from 'vitest';
import { CoopUi } from '../../src/multiplayer/coop/CoopUi';

/** Keys typed right after the chat box appears must reach the input, so focus cannot wait for a later task. */
describe('co-op chat box', () => {
  it('focuses the input before openChat returns', () => {
    // Like a browser, the input only takes focus while its container and form are both shown.
    const shown = new Set<string>();
    let focused = 0;
    const box = (name: string) => ({ classList: { add: () => { shown.add(name); } } });
    const ui = {
      api: { sessionActive: true, lockUi: () => {}, toast: () => {} }, chatIsOpen: false, chatFade: 0,
      chatBox: box('box'), chatForm: box('form'), chatInput: { focus: () => { if (shown.size === 2) focused++; } }, refreshChat: () => {},
    };
    CoopUi.prototype.openChat.call(ui as unknown as CoopUi);
    expect(focused).toBe(1);
  });
});
