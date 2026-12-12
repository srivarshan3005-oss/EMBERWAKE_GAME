/** Thrown by restore/deserialize when saved data is malformed. State is left untouched when this is thrown. */
export class SaveDataError extends Error {
  constructor(message: string) {
    super(`Invalid gameplay save data: ${message}`);
    this.name = 'SaveDataError';
  }
}

export function asRecord(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SaveDataError(`${what} must be an object`);
  return v as Record<string, unknown>;
}

export function asArray(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new SaveDataError(`${what} must be an array`);
  return v;
}

export function asNumber(v: unknown, what: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new SaveDataError(`${what} must be a finite number in [${min}, ${max}]`);
  }
  return v;
}

export function asString(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new SaveDataError(`${what} must be a string`);
  return v;
}

export function asBool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw new SaveDataError(`${what} must be a boolean`);
  return v;
}
