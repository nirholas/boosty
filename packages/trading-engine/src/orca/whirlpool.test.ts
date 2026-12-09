import { describe, it, expect, vi } from 'vitest';
import { OrcaWhirlpool } from './whirlpool.js';
import { DEFAULT_TRADING_CONFIG } from '../types.js';

const MINT_A = 'So11111111111111111111111111111111111111112';
const MINT_B = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const VAULT_A = '11111111111111111111111111111112';
const VAULT_B = 'SysvarRent111111111111111111111111111111111';
const POOL = 'HJPjoWUrhoZzkNfRpHuieeFk9WcZWjwy6PBjZ81ngndJ';

const FEE_RATE = 3000; // 0.30%

function buildPool(reserveA: bigint, reserveB: bigint) {
  const pool = new OrcaWhirlpool(DEFAULT_TRADING_CONFIG);
  vi.spyOn(pool, 'getWhirlpoolInfo').mockResolvedValue({
    address: POOL,
    tokenMintA: MINT_A,
    tokenMintB: MINT_B,
    tokenVaultA: VAULT_A,
    tokenVaultB: VAULT_B,
    feeRate: FEE_RATE,
  } as Awaited<ReturnType<OrcaWhirlpool['getWhirlpoolInfo']>>);

  const balances: Record<string, bigint> = { [VAULT_A]: reserveA, [VAULT_B]: reserveB };
  (pool as unknown as { connection: unknown }).connection = {
    getTokenAccountBalance: async (key: { toBase58(): string }) => ({
      value: { amount: balances[key.toBase58()]!.toString() },
    }),
  };
  return pool;
}

describe('OrcaWhirlpool.calculateSwapOutput', () => {
  const reserveA = 1_000_000_000_000n;
  const reserveB = 150_000_000_000n;

  it('exact-in: charges the fee and follows the constant product curve', async () => {
    const pool = buildPool(reserveA, reserveB);
    const amount = 10_000_000_000n;
    const result = await pool.calculateSwapOutput(POOL, amount, MINT_A, true);

    const net = (amount * (1_000_000n - BigInt(FEE_RATE))) / 1_000_000n;
    expect(result.amountIn).toBe(amount);
    expect(result.fee).toBe(amount - net);
    expect(result.amountOut).toBe((reserveB * net) / (reserveA + net));
    expect(result.minAmountOut).toBe((result.amountOut * 9900n) / 10000n);
    expect(result.priceImpact).toBeGreaterThan(0);
  });

  it('exact-in: swaps in the B to A direction using the opposite reserves', async () => {
    const pool = buildPool(reserveA, reserveB);
    const amount = 1_000_000_000n;
    const result = await pool.calculateSwapOutput(POOL, amount, MINT_B, true);
    const net = (amount * (1_000_000n - BigInt(FEE_RATE))) / 1_000_000n;
    expect(result.amountOut).toBe((reserveA * net) / (reserveB + net));
  });

  it('exact-out: returns the requested output and the input that pays for it', async () => {
    const pool = buildPool(reserveA, reserveB);
    const wanted = 1_000_000_000n;
    const result = await pool.calculateSwapOutput(POOL, wanted, MINT_A, false);

    expect(result.amountOut).toBe(wanted);
    expect(result.amountIn).toBeGreaterThan(0n);

    // Feeding the computed input back through exact-in must deliver at least the requested output.
    const roundTrip = await pool.calculateSwapOutput(POOL, result.amountIn, MINT_A, true);
    expect(roundTrip.amountOut).toBeGreaterThanOrEqual(wanted);
    // and one unit less input must not be enough to overshoot by more than rounding dust.
    expect(roundTrip.amountOut - wanted).toBeLessThan(wanted / 1000n);
  });

  it('exact-out: rejects outputs that drain the pool', async () => {
    const pool = buildPool(reserveA, reserveB);
    await expect(pool.calculateSwapOutput(POOL, reserveB, MINT_A, false)).rejects.toThrow(
      'Requested output exceeds the pool reserves'
    );
  });

  it('applies the caller slippage to the minimum output', async () => {
    const pool = buildPool(reserveA, reserveB);
    const result = await pool.calculateSwapOutput(POOL, 5_000_000_000n, MINT_A, true, 500);
    expect(result.minAmountOut).toBe((result.amountOut * 9500n) / 10000n);
  });
});
