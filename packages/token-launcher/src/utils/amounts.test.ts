import { describe, it, expect } from 'vitest';
import { toBaseUnits } from './amounts.js';
import { TokenLaunchError } from '../types.js';

describe('toBaseUnits', () => {
  it('converts whole and fractional amounts exactly', () => {
    expect(toBaseUnits('1', 9)).toBe(1_000_000_000n);
    expect(toBaseUnits('0.25', 9)).toBe(250_000_000n);
    expect(toBaseUnits('1.000000001', 9)).toBe(1_000_000_001n);
  });

  it('avoids floating point rounding', () => {
    expect(toBaseUnits('0.1', 18)).toBe(100_000_000_000_000_000n);
    expect(toBaseUnits('123456789.123456789', 9)).toBe(123_456_789_123_456_789n);
  });

  it('truncates digits past the mint precision', () => {
    expect(toBaseUnits('1.23456789', 6)).toBe(1_234_567n);
  });

  it('supports zero-decimal mints', () => {
    expect(toBaseUnits('42', 0)).toBe(42n);
    expect(toBaseUnits('42.9', 0)).toBe(42n);
  });

  it.each(['', '-1', '1e3', 'abc', '1.', '.5', '1,5'])('rejects %j', (bad) => {
    expect(() => toBaseUnits(bad, 9)).toThrow(TokenLaunchError);
  });
});
