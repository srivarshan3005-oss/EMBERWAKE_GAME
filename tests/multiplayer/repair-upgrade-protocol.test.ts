import { describe, expect, it } from 'vitest';
import { isSharedAction } from '../../src/multiplayer/DuoProtocol';

describe('co-op repair/upgrade actions', () => {
  it('accepts bare repair and upgrade requests', () => {
    expect(isSharedAction({ type: 'repair' })).toBe(true);
    expect(isSharedAction({ type: 'upgrade' })).toBe(true);
  });
  it('rejects extra fields so a guest cannot smuggle payloads', () => {
    expect(isSharedAction({ type: 'repair', hp: 9999 })).toBe(false);
    expect(isSharedAction({ type: 'upgrade', blueprintId: 'laboratory' })).toBe(false);
  });
});
