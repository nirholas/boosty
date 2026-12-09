/**
 * Logger utility for token-launcher
 */

import { pino } from 'pino';

const base = pino({
  name: 'token-launcher',
  level: process.env.LOG_LEVEL || 'info',
  serializers: { error: pino.stdSerializers.err },
  transport: process.env.NODE_ENV !== 'production' ? {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:standard',
    },
  } : undefined,
});

type LogMeta = Record<string, unknown>;
type LogMethod = (message: string, meta?: LogMeta) => void;

function method(level: 'debug' | 'info' | 'warn' | 'error'): LogMethod {
  return (message, meta) => {
    if (meta) {
      base[level](meta, message);
    } else {
      base[level](message);
    }
  };
}

/**
 * Logger taking `(message, meta)`. pino itself takes the metadata object first,
 * so calling it as `(message, meta)` would silently drop the metadata.
 */
export const logger = {
  debug: method('debug'),
  info: method('info'),
  warn: method('warn'),
  error: method('error'),
};
