import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { logger } from './logger.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('logger', () => {
  it('exposes the four levels with a (message, meta) signature', () => {
    for (const level of ['debug', 'info', 'warn', 'error'] as const) {
      expect(typeof logger[level]).toBe('function');
      expect(logger[level].length).toBeLessThanOrEqual(2);
    }
  });

  it('declares and installs the pino-pretty transport it configures outside production', () => {
    const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies).toHaveProperty('pino-pretty');
    expect(existsSync(join(packageDir, 'node_modules', 'pino-pretty'))).toBe(true);
  });
});
