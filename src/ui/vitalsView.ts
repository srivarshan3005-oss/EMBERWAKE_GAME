/** Pure view-model for the survival vitals HUD: real vitals in, display rows and warning text out. */
export interface VitalsInput { health: number; hunger: number; thirst: number; stamina: number; bodyTemp: number; sicknessSeconds: number; dead: boolean }
export type VitalLevel = 'ok' | 'low' | 'critical';
export interface VitalRow { id: 'health' | 'hunger' | 'thirst' | 'stamina'; label: string; value: number; level: VitalLevel }
export interface VitalsView { rows: VitalRow[]; temperature: { celsius: number; label: string; level: VitalLevel }; sick: boolean; dead: boolean }

/** Same threshold the vitals system uses to emit `vitals:critical`. */
export const CRITICAL_LEVEL = 20;
export const LOW_LEVEL = 40;
const clamp = (n: number): number => (Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);

export function levelOf(value: number): VitalLevel {
  return value <= CRITICAL_LEVEL ? 'critical' : value <= LOW_LEVEL ? 'low' : 'ok';
}

export function temperatureStatus(c: number): { label: string; level: VitalLevel } {
  if (!Number.isFinite(c)) return { label: 'Unknown', level: 'ok' };
  if (c < 35) return { label: 'Hypothermia', level: 'critical' };
  if (c < 36) return { label: 'Cold', level: 'low' };
  if (c > 39.5) return { label: 'Overheating', level: 'critical' };
  if (c > 38.5) return { label: 'Hot', level: 'low' };
  return { label: 'Normal', level: 'ok' };
}

export function vitalsView(v: VitalsInput): VitalsView {
  const row = (id: VitalRow['id'], label: string, raw: number): VitalRow => { const value = Math.round(clamp(raw)); return { id, label, value, level: levelOf(value) }; };
  return {
    rows: [row('health', 'Health', v.health), row('hunger', 'Food', v.hunger), row('thirst', 'Water', v.thirst), row('stamina', 'Stamina', v.stamina)],
    temperature: { celsius: Math.round(v.bodyTemp * 10) / 10, ...temperatureStatus(v.bodyTemp) },
    sick: v.sicknessSeconds > 0, dead: v.dead,
  };
}

export const WARNING_TEXT: Readonly<Record<string, string>> = {
  health: 'Critical: health is very low. Eat, drink and rest.',
  hunger: 'Critical: starving. Find or cook food.',
  thirst: 'Critical: dehydrated. Drink clean water.',
  temperature: 'Critical: body temperature is dangerous. Find shelter or a fire.',
};
export const RECOVERY_TEXT: Readonly<Record<string, string>> = {
  health: 'Health is recovering.', hunger: 'You are no longer starving.', thirst: 'You are hydrated again.', temperature: 'Body temperature is back to safe levels.',
};
