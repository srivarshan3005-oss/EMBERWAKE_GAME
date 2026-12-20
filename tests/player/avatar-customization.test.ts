import { describe, expect, it } from 'vitest';
import { PlayerAvatar } from '@/player/PlayerAvatar';

describe('PlayerAvatar customization', () => {
  it('exposes and switches all expanded hairstyle silhouettes', () => {
    const avatar = new PlayerAvatar();
    for (const style of ['short', 'swept', 'tied', 'curly', 'long'] as const) {
      expect(() => avatar.setHairStyle(style)).not.toThrow();
    }
    avatar.dispose();
  });

  it('applies expressive faces and returns timed expressions to neutral', () => {
    const avatar = new PlayerAvatar();
    expect(avatar.currentExpression).toBe('neutral');
    for (const expression of ['fearful', 'curious', 'determined', 'relief'] as const) {
      avatar.setExpression(expression);
      expect(avatar.currentExpression).toBe(expression);
    }
    avatar.setExpression('fearful', 0.1);
    avatar.animate(0.2, 0, true);
    expect(avatar.currentExpression).toBe('neutral');
    avatar.setExpression('invalid-expression');
    expect(avatar.currentExpression).toBe('neutral');
    avatar.dispose();
  });

  it('switches face presets and wearable equipment without replacing the avatar', () => {
    const avatar = new PlayerAvatar();
    const identity = avatar.group;
    for (const face of ['classic', 'round', 'angular'] as const) avatar.setFacePreset(face);
    for (const item of ['none', 'goggles', 'headband', 'scarf', 'respirator', 'helmet', 'pauldron', 'radio'] as const) {
      expect(() => avatar.setAccessory(item)).not.toThrow();
    }
    avatar.setOutfitColor(0x344b52);
    expect(avatar.group).toBe(identity);
    avatar.dispose();
  });
});
