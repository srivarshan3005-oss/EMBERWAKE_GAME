import { describe, expect, it } from 'vitest';
import { InputState, lookSettings } from '@/input/InputState';

describe('InputState', () => {
  it('maps keys to movement axes and normalises diagonals', () => {
    const i = new InputState();
    i.keyDown('KeyW'); i.keyDown('KeyD');
    const m = i.move;
    expect(Math.hypot(m.x, m.y)).toBeCloseTo(1);
    expect(m.x).toBeGreaterThan(0); expect(m.y).toBeGreaterThan(0);
    i.keyUp('KeyW'); i.keyUp('KeyD');
    expect(i.move).toEqual({ x: 0, y: 0 });
  });
  it('wasPressed is true for exactly one frame; isDown persists', () => {
    const i = new InputState();
    i.keyDown('KeyE');
    expect(i.wasPressed('interact')).toBe(true);
    i.endFrame();
    expect(i.wasPressed('interact')).toBe(false);
    expect(i.isDown('interact')).toBe(true);
    i.keyDown('KeyE'); // key repeat does not re-trigger
    expect(i.wasPressed('interact')).toBe(false);
  });
  it('touch axis and touch button codes work', () => {
    const i = new InputState(true);
    i.setTouchAxis(0, 1);
    expect(i.move.y).toBe(1);
    i.keyDown('Touch:jump');
    expect(i.isDown('jump')).toBe(true);
  });
  it('keeps island grapple and creature tether on separate touch controls', () => {
    const i = new InputState();
    i.keyDown('KeyF');
    expect(i.wasPressed('grapple')).toBe(true);
    i.endFrame();
    i.keyDown('KeyQ');
    expect(i.wasPressed('tether')).toBe(true);
    const touch = new InputState(true);
    touch.keyDown('Touch:grapple');
    expect(touch.wasPressed('grapple')).toBe(true);
    touch.endFrame();
    touch.keyDown('Touch:attack');
    expect(touch.wasPressed('attack')).toBe(true);
    touch.endFrame();
    touch.keyDown('Touch:tether');
    expect(touch.wasPressed('tether')).toBe(true);
  });
  it('supports hold-to-crouch on touch and releases it cleanly', () => {
    const touch = new InputState(true);
    touch.keyDown('Touch:crouch');
    expect(touch.isDown('crouch')).toBe(true);
    touch.keyUp('Touch:crouch');
    expect(touch.isDown('crouch')).toBe(false);
    touch.keyDown('Touch:crouch');
    touch.releaseAll();
    expect(touch.isDown('crouch')).toBe(false);
  });
  it('clears pending touch actions and camera input on releaseAll', () => {
    const touch = new InputState(true);
    touch.tap('Touch:attack');
    touch.addLook(0.4, -0.2);
    touch.releaseAll();
    expect(touch.wasPressed('attack')).toBe(false);
    expect(touch.consumeLook()).toEqual({ dx: 0, dy: 0 });
  });
  it('gameplay lock silences everything except pause/debug', () => {
    const i = new InputState();
    i.setGameplayEnabled(false);
    i.keyDown('KeyW'); i.keyDown('Space'); i.keyDown('Escape'); i.addLook(1, 1); i.addZoom(2);
    expect(i.move).toEqual({ x: 0, y: 0 });
    expect(i.isDown('jump')).toBe(false);
    expect(i.consumeLook()).toEqual({ dx: 0, dy: 0 });
    expect(i.consumeZoom()).toBe(0);
    expect(i.wasPressed('pause')).toBe(true);
  });
  it('consumeLook resets and bind is additive', () => {
    const i = new InputState();
    i.addLook(0.5, 0.25);
    expect(i.consumeLook()).toEqual({ dx: 0.5, dy: 0.25 });
    expect(i.consumeLook()).toEqual({ dx: 0, dy: 0 });
    i.bind('craftingBench', ['KeyB']);
    i.bind('jump', ['KeyZ']);
    i.keyDown('KeyB'); i.keyDown('KeyZ');
    expect(i.isDown('craftingBench')).toBe(true);
    expect(i.isDown('jump')).toBe(true);
    i.keyUp('KeyZ'); i.keyDown('Space');
    expect(i.isDown('jump')).toBe(true); // default binding preserved
  });

  it('applies independent touch-look sensitivity without changing mouse-look sensitivity', () => {
    const input = new InputState(true);
    lookSettings.sensitivity = 1;
    lookSettings.touchSensitivity = 1.5;
    input.addLook(2, 1);
    input.addTouchLook(2, 1);
    expect(input.consumeLook()).toEqual({ dx: 5, dy: 2.5 });
    lookSettings.touchSensitivity = 1;
  });
  it('releaseAll clears stuck keys and touch axes', () => {
    const i = new InputState(true);
    i.keyDown('KeyW'); i.keyDown('Touch:crouch'); i.setTouchAxis(0.8, 0.6); i.releaseAll();
    expect(i.move).toEqual({ x: 0, y: 0 });
    expect(i.isDown('crouch')).toBe(false);
  });
  it('routes mobile quick actions and keeps U (registry), M (Expeditions) and backquote (full map) shortcuts; Y no longer opens maps', () => {
    const touch = new InputState(true);
    for (const [code, action] of [
      ['Touch:inventory', 'inventory'], ['Touch:crafting', 'crafting'], ['Touch:science', 'research'],
      ['Touch:civilization', 'civilization'], ['Touch:revival', 'revival'], ['Touch:missions', 'journal'], ['Touch:map', 'map'],
      ['Touch:build', 'build'], ['Touch:character', 'character'], ['Touch:frontier', 'frontierPanel'],
    ] as const) {
      touch.tap(code);
      expect(touch.wasPressed(action)).toBe(true);
      touch.endFrame();
    }
    const desktop = new InputState();
    desktop.keyDown('KeyU');
    expect(desktop.wasPressed('revival')).toBe(true);
    desktop.endFrame();
    desktop.keyDown('KeyM');
    expect(desktop.wasPressed('map')).toBe(true);
    desktop.endFrame();
    // Team 6 key audit: Y used to fire both `map` (Expeditions) and `worldMap` (arena map) at once. It now fires neither;
    // the backquote key drives the mode-gated full-map actions instead (see tests/input/key-mapping.test.ts).
    desktop.keyDown('KeyY');
    expect(desktop.wasPressed('map')).toBe(false);
    expect(desktop.wasPressed('worldMap')).toBe(false);
    desktop.endFrame();
    desktop.keyDown('Backquote');
    expect(desktop.wasPressed('worldMap')).toBe(true);
    expect(desktop.wasPressed('map')).toBe(false);
  });

  it('releases held touch actions when gameplay input is disabled', () => {
    const i = new InputState(true);
    i.keyDown('Touch:crouch'); i.setTouchAxis(0, 1);
    i.setGameplayEnabled(false);
    expect(i.isDown('crouch')).toBe(false);
    expect(i.move).toEqual({ x: 0, y: 0 });
    i.setGameplayEnabled(true);
    expect(i.isDown('crouch')).toBe(false);
  });
});
