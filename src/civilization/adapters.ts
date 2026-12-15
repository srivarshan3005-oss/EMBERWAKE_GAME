/**
 * Small adapter helpers so other teams' real modules can be plugged in without
 * touching civilization code. They only wrap functions you give them.
 */
import type { CivilizationEvents, ClockPort, EventPort, StockpilePort } from './ports';

/** Wrap any `(type, payload) => void` emitter (e.g. Claude 1's event bus). */
export function createEventPort(emit: (type: string, payload: unknown) => void): EventPort {
  return { emit<K extends keyof CivilizationEvents>(type: K, payload: CivilizationEvents[K]) { emit(type, payload); } };
}

/** Wrap Claude 2's inventory/stockpile functions. */
export function createStockpilePort(fns: {
  count: (item: string) => number;
  add: (item: string, qty: number) => void;
  remove: (item: string, qty: number) => boolean;
}): StockpilePort {
  return {
    count: (i) => fns.count(i),
    add: (i, q) => fns.add(i, q),
    remove: (i, q) => (fns.count(i) >= q ? fns.remove(i, q) : false),
  };
}

/** Derive the hour of day from total elapsed game seconds (wraps every `dayLengthSeconds`). */
export function createClockPort(totalGameSeconds: () => number, dayLengthSeconds = 600, startHour = 8): ClockPort {
  return { hourOfDay: () => (startHour + (totalGameSeconds() / dayLengthSeconds) * 24) % 24 };
}
