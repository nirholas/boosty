import { describe, it, expect } from 'vitest';
import { processBalanceTask } from '../queue/workers/balance-worker.js';
import type { Task, WorkerContext } from '../types.js';

const task: Task = {
  type: 'check-balance',
  payload: { walletId: 'wallet-1', tokenMints: ['mint-a'] },
  priority: 'normal',
  maxRetries: 0,
  timeout: 1000,
} as unknown as Task;

const metricsCollector = {} as WorkerContext['metricsCollector'];

describe('balance worker', () => {
  it('fails instead of inventing balances when no wallet manager is configured', async () => {
    const result = await processBalanceTask(task, { redis: null, metricsCollector });

    expect(result.success).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.error).toMatch(/wallet manager/i);
  });

  it('reports the balances the wallet manager returns', async () => {
    const getBalance = async (_walletId: string, mint?: string) => (mint ? 42n : 1_500_000_000n);
    const result = await processBalanceTask(task, {
      redis: null,
      metricsCollector,
      walletManager: { getBalance },
    });

    expect(result.success).toBe(true);
    const data = result.data as { solBalance: string; tokenBalances: Record<string, string> };
    expect(data.solBalance).toBe('1500000000');
    expect(data.tokenBalances).toEqual({ 'mint-a': '42' });
  });
});
