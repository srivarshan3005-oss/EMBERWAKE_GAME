import { describe, expect, it } from 'vitest';
import { InputState } from '@/input/InputState';

/** The extra binds the live modules add at init (BattleWorldModule, BattleMapModule, MapHudModule). */
function liveInput(): InputState {
  const i = new InputState(false);
  i.bind('matchPanel', ['KeyY']); i.bind('worldMap', ['Backquote']); i.bind('fullMap', ['Backquote']);
  return i;
}
const ACTIONS = ['map', 'worldMap', 'fullMap', 'matchPanel', 'toggleView', 'revival', 'journal'];
const firedBy = (code: string): string[] => { const i = liveInput(); i.keyDown(code); return ACTIONS.filter((a) => i.wasPressed(a)); };

describe('map-related key mapping (regression for the Y / M / V conflicts)', () => {
  it('M opens Expeditions (map) and nothing else', () => expect(firedBy('KeyM')).toEqual(['map']));
  it('Y is the match panel only: it no longer opens Expeditions or a map', () => expect(firedBy('KeyY')).toEqual(['matchPanel']));
  it('V is the camera toggle only: it never opens a map', () => expect(firedBy('KeyV')).toEqual(['toggleView']));
  it('backquote reaches only the two mode-gated map actions, never panels or the camera', () => expect(firedBy('Backquote').sort()).toEqual(['fullMap', 'worldMap']));
  it('U and J keep their own actions', () => { expect(firedBy('KeyU')).toEqual(['revival']); expect(firedBy('KeyJ')).toEqual(['journal']); });
  it('the touch Map button opens Expeditions only, not the arena map as well', () => {
    const i = liveInput(); i.keyDown('Touch:map');
    expect(ACTIONS.filter((a) => i.wasPressed(a))).toEqual(['map']);
  });
  it('no keyboard code is shared by two actions except the deliberately mode-gated map pair', () => {
    const i = liveInput(); const owners = new Map<string, string[]>();
    const names = ['moveForward', 'moveBack', 'moveLeft', 'moveRight', 'jump', 'sprint', 'interact', 'toggleView', 'pause', 'debug', 'inventory', 'crafting', 'journal', 'map', 'worldMap', 'fullMap', 'matchPanel', 'revival', 'research', 'build', 'gather', 'character', 'adventure', 'villagers', 'civilization', 'blocks', 'climate', 'stockpile', 'techtree', 'lab', 'industry', 'coopPanel', 'comms', 'coopPing', 'coopTalk', 'coopChat', 'crouch', 'attack', 'grapple', 'tether'];
    for (const a of names) for (const c of i.keyCodes(a)) owners.set(c, [...(owners.get(c) ?? []), a]);
    const shared = [...owners.entries()].filter(([, a]) => a.length > 1).map(([c, a]) => `${c}:${a.sort().join('+')}`);
    // ArrowUp/Down/Left/Right alias the movement keys of the same direction, which is intended; the only cross-action share is the map pair.
    expect(shared).toEqual(['Backquote:fullMap+worldMap']);
  });
});
