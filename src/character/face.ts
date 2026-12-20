/** Lightweight, original face-expression presets shared by the local and co-op avatars. */
export const FACE_EXPRESSIONS = ['neutral', 'fearful', 'curious', 'determined', 'relief'] as const;
export type FaceExpression = (typeof FACE_EXPRESSIONS)[number];

export interface FaceExpressionPose {
  /** Relative eye opening; 1 is the neutral sculpt. */
  eyeOpen: number;
  /** Vertical eyebrow offset in avatar-local units. */
  browLift: number;
  /** Symmetric inward/outward eyebrow tilt in radians. */
  browTilt: number;
  /** Relative mouth width. */
  mouthWidth: number;
  /** Smile/frown curvature; positive values lift the mouth corners. */
  mouthCurve: number;
  /** Relative mouth opening. Zero uses the mouth line. */
  mouthOpen: number;
}

export const FACE_EXPRESSION_POSES: Readonly<Record<FaceExpression, FaceExpressionPose>> = Object.freeze({
  neutral: Object.freeze({ eyeOpen: 1, browLift: 0, browTilt: 0, mouthWidth: 1, mouthCurve: 0.08, mouthOpen: 0 }),
  fearful: Object.freeze({ eyeOpen: 1.32, browLift: 0.03, browTilt: -0.14, mouthWidth: 0.82, mouthCurve: -0.22, mouthOpen: 0.92 }),
  curious: Object.freeze({ eyeOpen: 1.22, browLift: 0.025, browTilt: 0.025, mouthWidth: 0.72, mouthCurve: 0.04, mouthOpen: 0.42 }),
  determined: Object.freeze({ eyeOpen: 0.84, browLift: -0.012, browTilt: 0.2, mouthWidth: 1.02, mouthCurve: -0.2, mouthOpen: 0 }),
  relief: Object.freeze({ eyeOpen: 0.94, browLift: 0.005, browTilt: -0.02, mouthWidth: 1.08, mouthCurve: 0.62, mouthOpen: 0 }),
});

export function isFaceExpression(value: unknown): value is FaceExpression {
  return typeof value === 'string' && (FACE_EXPRESSIONS as readonly string[]).includes(value);
}

export function sanitizeFaceExpression(value: unknown): FaceExpression {
  return isFaceExpression(value) ? value : 'neutral';
}

/** Action-driven expressions; null means the action should not override the current face. */
export function expressionForAction(action: string): FaceExpression | null {
  switch (action) {
    case 'examine': return 'curious';
    case 'revive': return 'determined';
    case 'reaction':
    case 'death': return 'fearful';
    case 'recover':
    case 'celebrate': return 'relief';
    default: return null;
  }
}

/** NPC conversation topics drive a subtle response from the player's avatar. */
export function expressionForDialogueTopic(topic: string): FaceExpression | null {
  switch (topic.trim().toLowerCase()) {
    case 'mission':
    case 'quest': return 'determined';
    case 'research':
    case 'science':
    case 'study': return 'curious';
    case 'danger':
    case 'warning': return 'fearful';
    case 'success':
    case 'thanks':
    case 'settlement': return 'relief';
    default: return null;
  }
}