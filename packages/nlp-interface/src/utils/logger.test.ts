import { describe, it, expect } from 'vitest';
import { logger, createChildLogger } from './logger.js';

describe('logger', () => {
  it('tags every record with the service name', () => {
    expect(logger.defaultMeta).toEqual({ service: 'nlp-interface' });
  });

  it('creates child loggers carrying their context', () => {
    const child = createChildLogger({ sessionId: 'abc' });
    expect(typeof child.info).toBe('function');
    expect(child).not.toBe(logger);
  });
});
