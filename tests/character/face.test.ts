import { describe, expect, it } from 'vitest';
import {
  FACE_EXPRESSIONS, FACE_EXPRESSION_POSES, expressionForAction,
  expressionForDialogueTopic, isFaceExpression, sanitizeFaceExpression,
} from '@/character/face';

describe('character facial expressions', () => {
  it('defines distinct finite poses for every supported expression', () => {
    const values = FACE_EXPRESSIONS.map((key) => FACE_EXPRESSION_POSES[key]);
    expect(values.every((pose) => Object.values(pose).every(Number.isFinite))).toBe(true);
    expect(new Set(values.map((pose) => JSON.stringify(pose))).size).toBe(FACE_EXPRESSIONS.length);
  });

  it('sanitizes unknown expression values to neutral', () => {
    expect(isFaceExpression('fearful')).toBe(true);
    expect(isFaceExpression('rage')).toBe(false);
    expect(sanitizeFaceExpression('rage')).toBe('neutral');
  });

  it('maps player actions and NPC dialogue topics to contextual expressions', () => {
    expect(expressionForAction('examine')).toBe('curious');
    expect(expressionForAction('revive')).toBe('determined');
    expect(expressionForAction('death')).toBe('fearful');
    expect(expressionForAction('recover')).toBe('relief');
    expect(expressionForDialogueTopic('research')).toBe('curious');
    expect(expressionForDialogueTopic('MISSION')).toBe('determined');
    expect(expressionForDialogueTopic('unrelated')).toBeNull();
  });
});