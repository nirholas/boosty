import { describe, it, expect } from 'vitest';
import { processSwapTask } from '../queue/workers/swap-worker.js';
import type { Task, TradeRecord, WorkerContext } from '../types.js';

const task: Task = {
  type: 'swap',
  campaignId: 'campaign-1',
  payload: {
    botId: 'bot-1',
    walletId: 'wallet-1',
    tokenMint: 'mint-a',
    direction: 'buy',
    amount: '1000000',
  },
  priority: 'normal',
  maxRetries: 0,
  timeout: 1000,
} as unknown as Task;

function metrics() {
  const trades: TradeRecord[] = [];
  const metricsCollector = {
    recordTrade: (t: TradeRecord) => trades.push(t),
  } as unknown as WorkerContext['metricsCollector'];
  return { trades, metricsCollector };
}

describe('swap worker', () => {
  it('fails and records a failed trade instead of inventing a signature when no trading engine is configured', async () => {
    const { trades, metricsCollector } = metrics();
    const result = await processSwapTask(task, { redis: null, metricsCollector });

    expect(result.success).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.error).toMatch(/trading engine/i);
    expect(trades).toHaveLength(1);
    expect(trades[0].success).toBe(false);
    expect(trades[0].signature).toBe('');
  });

  it('reports the signature and amounts the trading engine returns', async () => {
    const { trades, metricsCollector } = metrics();
    const executeSwap = async () => ({ signature: 'sig-real', amountIn: 1_000_000n, amountOut: 2_000_000n, fee: 5000n });
    const result = await processSwapTask(task, {
      redis: null,
      metricsCollector,
      tradingEngine: { executeSwap },
    });

    expect(result.success).toBe(true);
    expect((result.data as { signature: string }).signature).toBe('sig-real');
    expect(trades[0]).toMatchObject({ success: true, signature: 'sig-real', price: 2 });
  });
});
