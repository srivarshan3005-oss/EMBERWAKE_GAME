export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export interface Logger {
  debug(msg: string, ...args: unknown[]): void;
  info(msg: string, ...args: unknown[]): void;
  warn(msg: string, ...args: unknown[]): void;
  error(msg: string, ...args: unknown[]): void;
  child(scope: string): Logger;
}

/** Console logger. Only warn/error reach the console unless the level is lowered. */
export function createLogger(scope = 'emberwake', level: LogLevel = 'warn'): Logger {
  const emit = (lvl: LogLevel, msg: string, args: unknown[]): void => {
    if (ORDER[lvl] < ORDER[level]) return;
    const line = `[${scope}] ${msg}`;
    if (lvl === 'error') console.error(line, ...args);
    else console.warn(line, ...args);
  };
  return {
    debug: (m, ...a) => emit('debug', m, a),
    info: (m, ...a) => emit('info', m, a),
    warn: (m, ...a) => emit('warn', m, a),
    error: (m, ...a) => emit('error', m, a),
    child: (s) => createLogger(`${scope}:${s}`, level),
  };
}

export const silentLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silentLogger,
};
