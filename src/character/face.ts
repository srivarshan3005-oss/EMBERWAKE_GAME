/**
 * Facial expression, blinking, gaze and lip-sync foundations. Pure maths: no Three.js, no DOM.
 *
 * `FaceController.update(dt)` returns a `FacePose`; `PlayerAvatar.applyFace` maps it onto the
 * procedural face parts (eyelids, brows, mouth, irises). All values are smoothed so expression
 * changes never snap.
 *
 * Conventions: lids 0 = open, 1 = closed. browRaise -1..1 (down..up). browAngle -1..1 where
 * positive pulls the inner end of the brow DOWN (anger/concentration) and negative lifts it (sadness).
 * smile -1..1 (frown..smile). mouthOpen 0..1. lookX/lookY -1..1 (character's right / up).
 */
import type { ActionState } from './animation';

export const EXPRESSIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'focused', 'tired', 'pain', 'asleep',
  // Appended (never reordered) so existing wire codes 0..8 keep their meaning.
  'fearful', 'curious', 'determined', 'relief'] as const;
export type ExpressionName = (typeof EXPRESSIONS)[number];

export interface FacePose {
  lidL: number; lidR: number;
  browRaiseL: number; browRaiseR: number; browAngleL: number; browAngleR: number;
  smile: number; mouthOpen: number; cheek: number;
  lookX: number; lookY: number;
}
export type FaceKey = keyof FacePose;
export const FACE_KEYS: readonly FaceKey[] = [
  'lidL', 'lidR', 'browRaiseL', 'browRaiseR', 'browAngleL', 'browAngleR', 'smile', 'mouthOpen', 'cheek', 'lookX', 'lookY',
];
export const NEUTRAL_FACE: Readonly<FacePose> = Object.freeze({
  lidL: 0, lidR: 0, browRaiseL: 0, browRaiseR: 0, browAngleL: 0, browAngleR: 0, smile: 0, mouthOpen: 0, cheek: 0, lookX: 0, lookY: 0,
});
export const createFacePose = (): FacePose => ({ ...NEUTRAL_FACE });

type Weights = Partial<Pick<FacePose, 'smile' | 'mouthOpen' | 'cheek'>> & {
  lid?: number; browRaise?: number; browAngle?: number;
};
/** Target weights for each expression (before intensity scaling). */
export const EXPRESSION_WEIGHTS: Readonly<Record<ExpressionName, Weights>> = {
  neutral: {},
  happy: { smile: 0.75, cheek: 0.6, lid: 0.14, browRaise: 0.16 },
  sad: { smile: -0.45, browAngle: -0.7, browRaise: 0.05, lid: 0.22 },
  angry: { smile: -0.25, browAngle: 0.85, browRaise: -0.3, lid: 0.26 },
  surprised: { browRaise: 1, mouthOpen: 0.55, lid: 0 },
  focused: { browAngle: 0.35, browRaise: -0.1, lid: 0.24, smile: -0.05 },
  tired: { lid: 0.5, browRaise: -0.12, smile: -0.1, browAngle: -0.2 },
  pain: { lid: 0.62, browAngle: -0.55, browRaise: 0.25, mouthOpen: 0.35, smile: -0.5 },
  asleep: { lid: 1 },
  fearful: { browRaise: 0.85, browAngle: -0.5, mouthOpen: 0.3, smile: -0.35, lid: 0 },
  curious: { browRaise: 0.35, browAngle: -0.1, smile: 0.2, lid: 0.05 },
  determined: { browAngle: 0.55, browRaise: -0.15, lid: 0.18, smile: 0.05, cheek: 0.1 },
  relief: { lid: 0.3, browRaise: 0.1, browAngle: -0.3, smile: 0.35, mouthOpen: 0.12, cheek: 0.2 },
};

/** Wire code for an expression: its index in EXPRESSIONS (0 = neutral). */
export function expressionToWire(name: ExpressionName): number {
  const i = EXPRESSIONS.indexOf(name);
  return i < 0 ? 0 : i;
}
/** Expression for a received wire code, or null for neutral, out-of-range, non-integer or non-number input. */
export function expressionFromWire(code: unknown): ExpressionName | null {
  if (typeof code !== 'number' || !Number.isInteger(code) || code <= 0 || code >= EXPRESSIONS.length) return null;
  return EXPRESSIONS[code] ?? null;
}
const LEGACY_EQUIVALENT: Partial<Record<ExpressionName, ExpressionName>> = { fearful: 'surprised', curious: 'neutral', determined: 'focused', relief: 'happy' };
/** Wire code an older peer can parse: expressions it does not know map to the closest original one (curious becomes neutral). */
export function expressionToLegacyWire(name: ExpressionName): number {
  return expressionToWire(LEGACY_EQUIVALENT[name] ?? name);
}
/** Receivers prefer the exact code (`ex2`, sent only for expressions older peers lack) and fall back to the legacy `ex`. */
export function expressionFromSnapshotWire(ex: unknown, ex2: unknown): ExpressionName | null {
  return expressionFromWire(ex2 ?? ex) ?? (ex2 === undefined ? null : expressionFromWire(ex));
}
/** How long a received expression is held without a refresh before the face returns to neutral. */
export const REMOTE_EXPRESSION_HOLD = 1.2;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);

/** Pose-space target for an expression at `intensity` (0..1). Asymmetry-free; callers may add their own. */
export function expressionTarget(name: ExpressionName, intensity = 1, out: FacePose = createFacePose()): FacePose {
  const w = EXPRESSION_WEIGHTS[name] ?? {};
  const k = clamp01(intensity);
  Object.assign(out, NEUTRAL_FACE);
  out.lidL = out.lidR = (w.lid ?? 0) * k;
  out.browRaiseL = out.browRaiseR = (w.browRaise ?? 0) * k;
  out.browAngleL = out.browAngleR = (w.browAngle ?? 0) * k;
  out.smile = (w.smile ?? 0) * k;
  out.mouthOpen = (w.mouthOpen ?? 0) * k;
  out.cheek = (w.cheek ?? 0) * k;
  return out;
}

/** Expression implied by what the body is doing, or null when the action implies none. */
export function expressionForAction(action: ActionState | null | undefined): { name: ExpressionName; intensity: number } | null {
  switch (action) {
    case 'death': return { name: 'asleep', intensity: 1 };
    case 'recover': return { name: 'tired', intensity: 0.8 };
    case 'revive': return { name: 'tired', intensity: 0.6 };
    case 'reaction': return { name: 'pain', intensity: 0.9 };
    case 'celebrate': return { name: 'happy', intensity: 1 };
    case 'gather': case 'craft': case 'build': return { name: 'focused', intensity: 0.7 };
    case 'examine': return { name: 'focused', intensity: 0.5 };
    default: return null;
  }
}

/** Per-character personality: resting expression, blink cadence and how lively the eyes are. */
export interface FaceProfile {
  readonly resting: ExpressionName;
  /** 0..1 strength of the resting expression. */
  readonly restingStrength: number;
  /** Multiplier on blink frequency (1 = about every 4 s). */
  readonly blinkRate: number;
  /** Multiplier on idle gaze movement. */
  readonly gaze: number;
}
export const DEFAULT_FACE_PROFILE: FaceProfile = Object.freeze({ resting: 'neutral', restingStrength: 0, blinkRate: 1, gaze: 1 });

/** Small deterministic PRNG (mulberry32) so blink timing is reproducible in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Closure (0..1) of a blink at normalised time since it started, in seconds. */
export const BLINK_CLOSE = 0.055;
export const BLINK_HOLD = 0.035;
export const BLINK_OPEN = 0.11;
export const BLINK_DURATION = BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN;
export function blinkCurve(t: number): number {
  if (t <= 0 || t >= BLINK_DURATION) return 0;
  if (t < BLINK_CLOSE) { const x = t / BLINK_CLOSE; return x * x * (3 - 2 * x); }
  if (t < BLINK_CLOSE + BLINK_HOLD) return 1;
  const x = (t - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN;
  return 1 - x * x * (3 - 2 * x);
}

/** A mouth-opening keyframe produced from text. */
export interface VisemeFrame { readonly t: number; readonly open: number }

const VOWEL_OPEN: Readonly<Record<string, number>> = { a: 1, o: 0.8, e: 0.6, u: 0.5, i: 0.4, y: 0.35 };

/**
 * Foundation lip-sync: converts text to a mouth-opening timeline (vowels open the mouth,
 * consonants partially, spaces and punctuation close it). This is amplitude-driven, not a
 * phoneme-accurate viseme set; it gives believable talking motion for dialogue lines.
 */
export function lipSyncFromText(text: string, charsPerSecond = 13): VisemeFrame[] {
  const cps = clamp(Number.isFinite(charsPerSecond) ? charsPerSecond : 13, 4, 30);
  const frames: VisemeFrame[] = [];
  let t = 0;
  const step = 1 / cps;
  for (const ch of String(text).slice(0, 600).toLowerCase()) {
    let open = 0;
    let dt = step;
    if (VOWEL_OPEN[ch] !== undefined) open = VOWEL_OPEN[ch] as number;
    else if (/[a-z]/.test(ch)) open = 0.18;
    else if (/[,;:]/.test(ch)) dt = step * 3;
    else if (/[.!?]/.test(ch)) dt = step * 5;
    else if (/\s/.test(ch)) dt = step * 0.8;
    frames.push({ t, open });
    t += dt;
  }
  frames.push({ t, open: 0 });
  return frames;
}

/** Linear sample of a viseme timeline; returns 0 after the end. */
export function sampleVisemes(frames: readonly VisemeFrame[], time: number): number {
  if (frames.length === 0 || time < 0) return 0;
  const last = frames[frames.length - 1] as VisemeFrame;
  if (time >= last.t) return 0;
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((frames[mid] as VisemeFrame).t <= time) lo = mid; else hi = mid; }
  const a = frames[lo] as VisemeFrame;
  const b = frames[hi] as VisemeFrame;
  const span = b.t - a.t;
  return span <= 1e-6 ? a.open : a.open + (b.open - a.open) * ((time - a.t) / span);
}

export interface FaceContext {
  /** Current body action; drives automatic expressions. */
  action?: ActionState | null;
  /** True while the eyes are under water (blinking is suppressed). */
  submerged?: boolean;
}

/**
 * Per-character face state machine: expression target, blinking, idle gaze and speech.
 * Allocation-free in `update`.
 */
export class FaceController {
  readonly pose: FacePose = createFacePose();
  profile: FaceProfile;
  private readonly rng: () => number;
  private readonly target = createFacePose();
  private readonly scratch = createFacePose();
  private expression: ExpressionName = 'neutral';
  private intensity = 1;
  private holdLeft = 0;
  private blinkIn: number;
  private blinkT = -1;
  private pendingDouble = false;
  private gazeX = 0; private gazeY = 0; private gazeIn: number;
  private lookOverride: { x: number; y: number } | null = null;
  private lookLeft = 0;
  private speech: readonly VisemeFrame[] | null = null;
  private speechT = 0;
  private speechLevel = 0;
  private time = 0;
  private blinkClosure = 0;
  private autoName: ExpressionName | null = null;

  constructor(seed = 1, profile: FaceProfile = DEFAULT_FACE_PROFILE) {
    this.rng = mulberry32(seed);
    this.profile = profile;
    this.blinkIn = this.nextBlinkInterval();
    this.gazeIn = 1 + this.rng() * 2;
  }

  get currentExpression(): ExpressionName { return this.expression; }
  get isSpeaking(): boolean { return this.speech !== null; }
  /**
   * The expression that is actually showing because of an explicit call or the current action
   * (never the personality resting look), used to decide what to replicate to other players.
   */
  get effectiveExpression(): ExpressionName {
    if (this.expression !== 'neutral') return this.expression;
    return this.autoName ?? 'neutral';
  }
  /** 0..1 eyelid closure caused by the blink alone (for tests and diagnostics). */
  get blink(): number { return this.blinkClosure; }

  /**
   * Sets the expression. `holdSeconds` > 0 keeps it for that long before returning to the resting
   * look; 0 keeps it until changed.
   */
  setExpression(name: ExpressionName, intensity = 1, holdSeconds = 0): void {
    this.expression = (EXPRESSIONS as readonly string[]).includes(name) ? name : 'neutral';
    this.intensity = clamp01(Number.isFinite(intensity) ? intensity : 1);
    this.holdLeft = holdSeconds > 0 ? holdSeconds : 0;
  }

  /** Looks towards a point (-1..1 each axis) for `seconds`, then resumes idle gaze. */
  lookAt(x: number, y: number, seconds = 1.5): void {
    const fin = (v: number): number => (Number.isFinite(v) ? v : 0);
    this.lookOverride = { x: clamp(fin(x), -1, 1), y: clamp(fin(y), -1, 1) };
    this.lookLeft = Number.isFinite(seconds) ? Math.max(0, seconds) : 1.5;
  }

  triggerBlink(): void { if (this.blinkT < 0) this.blinkT = 0; }

  speak(text: string, charsPerSecond?: number): void {
    const frames = lipSyncFromText(text, charsPerSecond);
    this.speech = frames.length > 1 ? frames : null;
    this.speechT = 0;
  }
  stopSpeaking(): void { this.speech = null; this.speechT = 0; }

  private nextBlinkInterval(): number {
    const rate = clamp(this.profile.blinkRate, 0.2, 4);
    return (2.4 + this.rng() * 3.2) / rate;
  }

  update(dt: number, ctx: FaceContext = {}): Readonly<FacePose> {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this.time += step;

    // Expression target: manual expression if set (non-neutral), else action-driven, else resting look.
    if (this.holdLeft > 0) { this.holdLeft -= step; if (this.holdLeft <= 0) { this.expression = 'neutral'; this.intensity = 1; } }
    const auto = expressionForAction(ctx.action);
    this.autoName = auto ? auto.name : null;
    const p = this.profile;
    let name: ExpressionName; let k: number;
    if (this.expression !== 'neutral') { name = this.expression; k = this.intensity; }
    else if (auto) { name = auto.name; k = auto.intensity; }
    else { name = p.resting; k = p.restingStrength; }
    expressionTarget(name, k, this.target);
    // A little life in the brows so a held expression is never perfectly static.
    const idleBrow = Math.sin(this.time * 0.9) * 0.03;
    this.target.browRaiseL += idleBrow; this.target.browRaiseR += idleBrow * 0.8;

    // Speech drives the mouth.
    let speaking = 0;
    if (this.speech) {
      this.speechT += step;
      const lastT = (this.speech[this.speech.length - 1] as VisemeFrame).t;
      if (this.speechT >= lastT) { this.speech = null; } else speaking = sampleVisemes(this.speech, this.speechT);
    }
    this.speechLevel += (speaking - this.speechLevel) * Math.min(1, step * 28);
    this.target.mouthOpen = Math.max(this.target.mouthOpen, this.speechLevel);
    if (this.speechLevel > 0.05) this.target.smile *= 0.6;

    // Gaze.
    if (this.lookLeft > 0) { this.lookLeft -= step; if (this.lookLeft <= 0) this.lookOverride = null; }
    this.gazeIn -= step;
    if (this.gazeIn <= 0) {
      const live = clamp(p.gaze, 0, 3);
      this.gazeX = (this.rng() * 2 - 1) * 0.5 * live;
      this.gazeY = (this.rng() * 2 - 1) * 0.22 * live;
      this.gazeIn = (1.2 + this.rng() * 2.6) / Math.max(0.3, live);
    }
    this.target.lookX = clamp(this.lookOverride ? this.lookOverride.x : this.gazeX, -1, 1);
    this.target.lookY = clamp(this.lookOverride ? this.lookOverride.y : this.gazeY, -1, 1);

    // Blink: independent closure combined with the expression lid with max().
    const sleeping = Math.min(this.target.lidL, this.target.lidR) > 0.9;
    if (this.blinkT >= 0) {
      this.blinkT += step;
      if (this.blinkT >= BLINK_DURATION) {
        this.blinkT = -1;
        if (this.pendingDouble) { this.pendingDouble = false; this.blinkIn = 0.16; } else this.blinkIn = this.nextBlinkInterval();
      }
    } else if (!sleeping && !ctx.submerged) {
      this.blinkIn -= step;
      if (this.blinkIn <= 0) { this.blinkT = 0; this.pendingDouble = this.rng() < 0.1; }
    }
    this.blinkClosure = this.blinkT >= 0 ? blinkCurve(this.blinkT) : 0;

    // Smooth towards the target (blink and speech are already shaped, so they apply directly).
    const s = this.scratch;
    const slow = 1 - Math.exp(-step * 9);
    const fast = 1 - Math.exp(-step * 20);
    for (const key of FACE_KEYS) {
      const rate = key === 'lookX' || key === 'lookY' || key === 'mouthOpen' ? fast : slow;
      s[key] += (this.target[key] - s[key]) * rate;
    }
    const lidBlink = this.blinkClosure;
    this.pose.lidL = Math.max(s.lidL, lidBlink);
    this.pose.lidR = Math.max(s.lidR, lidBlink);
    this.pose.browRaiseL = s.browRaiseL; this.pose.browRaiseR = s.browRaiseR;
    this.pose.browAngleL = s.browAngleL; this.pose.browAngleR = s.browAngleR;
    this.pose.smile = s.smile; this.pose.cheek = s.cheek; this.pose.lookX = s.lookX; this.pose.lookY = s.lookY;
    this.pose.mouthOpen = s.mouthOpen;
    return this.pose;
  }
}
