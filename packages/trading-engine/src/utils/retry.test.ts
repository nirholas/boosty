import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  DEFAULT_RETRY_CONFIG,
  calculateBackoffDelay,
  isRetryableError,
  withRetry,
  type RetryConfig,
} from './retry.js';

const noJitter: RetryConfig = {
  ...DEFAULT_RETRY_CONFIG,
  initialDelayMs: 100,
  maxDelayMs: 1000,
  backoffMultiplier: 2,
  jitterFactor: 0,
};

describe('calculateBackoffDelay', () => {
  it('grows exponentially with the attempt number', () => {
    expect(calculateBackoffDelay(0, noJitter)).toBe(100);
    expect(calculateBackoffDelay(1, noJitter)).toBe(200);
    expect(calculateBackoffDelay(2, noJitter)).toBe(400);
  });

  it('never exceeds the configured maximum', () => {
    expect(calculateBackoffDelay(10, noJitter)).toBe(1000);
  });

  it('keeps jitter inside the configured band', () => {
    const config = { ...noJitter, jitterFactor: 0.25 };
    for (let i = 0; i < 200; i++) {
      const delay = calculateBackoffDelay(1, config);
      expect(delay).toBeGreaterThanOrEqual(150);
      expect(delay).toBeLessThanOrEqual(250);
    }
  });
});

describe('isRetryableError', () => {
  it('retries known transient network and HTTP failures', () => {
    expect(isRetryableError(new Error('read ECONNRESET'), DEFAULT_RETRY_CONFIG)).toBe(true);
    expect(isRetryableError(new Error('Request failed with status 429'), DEFAULT_RETRY_CONFIG)).toBe(true);
    expect(isRetryableError('503 Service Unavailable', DEFAULT_RETRY_CONFIG)).toBe(true);
  });

  it('retries fetch TypeErrors', () => {
    expect(isRetryableError(new TypeError('failed to fetch resource'), { ...DEFAULT_RETRY_CONFIG, retryableErrors: [] })).toBe(true);
  });

  it('does not retry unrelated errors', () => {
    expect(isRetryableError(new Error('insufficient funds'), DEFAULT_RETRY_CONFIG)).toBe(false);
  });

  it('defers to a custom predicate when one is supplied', () => {
    const config = { ...DEFAULT_RETRY_CONFIG, isRetryable: (e: unknown) => String(e).includes('again') };
    expect(isRetryableError(new Error('ECONNRESET'), config)).toBe(false);
    expect(isRetryableError(new Error('try again'), config)).toBe(true);
  });
});

describe('withRetry', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const fast = { initialDelayMs: 1, maxDelayMs: 2, jitterFactor: 0 };

  it('returns the first successful result without retrying', async () => {
    const fn = vi.fn(async () => 'ok');
    await expect(withRetry(fn, fast)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries retryable failures and passes attempt state through', async () => {
    const attempts: number[] = [];
    const fn = vi.fn(async (state: { attempt: number }) => {
      attempts.push(state.attempt);
      if (state.attempt < 2) throw new Error('ETIMEDOUT');
      return 'recovered';
    });
    await expect(withRetry(fn, { ...fast, maxAttempts: 3 })).resolves.toBe('recovered');
    expect(attempts).toEqual([0, 1, 2]);
  });

  it('throws immediately for non-retryable errors', async () => {
    const fn = vi.fn(async () => {
      throw new Error('invalid signature');
    });
    await expect(withRetry(fn, { ...fast, maxAttempts: 5 })).rejects.toThrow('invalid signature');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('gives up with the last error once attempts are exhausted', async () => {
    const fn = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    await expect(withRetry(fn, { ...fast, maxAttempts: 3 })).rejects.toThrow('ECONNRESET');
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
