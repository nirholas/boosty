import { describe, it, expect, vi, afterEach } from 'vitest';
import { X402PaymentService } from './service.js';

function sessionId(): string {
  const service = Object.create(X402PaymentService.prototype) as { generateSessionId(): string };
  return service.generateSessionId();
}

describe('payment session ids', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('are x402_ followed by a version 4 UUID', () => {
    expect(sessionId()).toMatch(/^x402_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('do not depend on the clock or Math.random', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    vi.spyOn(Math, 'random').mockReturnValue(0.123456789);
    expect(sessionId()).not.toBe(sessionId());
  });
});
