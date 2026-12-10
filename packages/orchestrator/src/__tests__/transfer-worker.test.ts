import { describe, it, expect } from 'vitest';
import { processTransferTask } from '../queue/workers/transfer-worker.js';
import type { Task, WorkerContext } from '../types.js';

const task: Task = {
  type: 'transfer',
  payload: { fromWalletId: 'wallet-1', toAddress: 'dest-address', amount: '1000' },
  priority: 'normal',
  maxRetries: 0,
  timeout: 1000,
} as unknown as Task;

const metricsCollector = {} as WorkerContext['metricsCollector'];

describe('transfer worker', () => {
  it('fails instead of inventing a signature when no wallet manager is configured', async () => {
    const result = await processTransferTask(task, { redis: null, metricsCollector });

    expect(result.success).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.error).toMatch(/wallet manager/i);
  });

  it('reports the signature the wallet manager returns', async () => {
    const calls: unknown[] = [];
    const transfer = async (params: unknown) => {
      calls.push(params);
      return { signature: 'sig-real' };
    };
    const result = await processTransferTask(task, {
      redis: null,
      metricsCollector,
      walletManager: { transfer },
    });

    expect(result.success).toBe(true);
    expect((result.data as { signature: string }).signature).toBe('sig-real');
    expect(calls[0]).toMatchObject({ fromWalletId: 'wallet-1', toAddress: 'dest-address', amount: 1000n });
  });
});
