import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMnemonic } from '@boosty/mcp-wallet-manager';

type Handlers = typeof import('./wallet-handlers.js');

const PASSWORD = 'c0rrect-Horse-battery-Staple-9X!';

async function loadHandlers(): Promise<Handlers> {
  vi.resetModules();
  return import('./wallet-handlers.js');
}

describe('wallet handlers', () => {
  const mnemonic = generateMnemonic(128);

  beforeEach(() => {
    process.env.MASTER_MNEMONIC = mnemonic;
    process.env.MASTER_PASSWORD = PASSWORD;
  });

  afterEach(() => {
    delete process.env.MASTER_MNEMONIC;
    delete process.env.MASTER_PASSWORD;
    delete process.env.ENCRYPTION_KEY;
  });

  it('refuses to create wallets without a master mnemonic', async () => {
    delete process.env.MASTER_MNEMONIC;
    const handlers = await loadHandlers();

    const result = await handlers.createWalletSwarm({ count: 1 });

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe('MASTER_MNEMONIC_MISSING');
  });

  it('refuses to create wallets without an encryption password', async () => {
    delete process.env.MASTER_PASSWORD;
    const handlers = await loadHandlers();

    const result = await handlers.createWalletSwarm({ count: 1 });

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe('MASTER_PASSWORD_MISSING');
  });

  it('rejects counts outside 1-1000 and non-integers', async () => {
    const handlers = await loadHandlers();

    for (const count of [0, 1001, 2.5]) {
      const result = await handlers.createWalletSwarm({ count });
      expect(result.error?.code).toBe('INVALID_COUNT');
    }
  });

  it('derives distinct, deterministic swarm addresses that never reuse the master', async () => {
    const first = await loadHandlers();
    const created = await first.createWalletSwarm({ count: 3, tag: 'alpha' });

    expect(created.success).toBe(true);
    expect(created.data?.count).toBe(3);
    expect(created.data?.totalFunded).toBe('0');
    const addresses = created.data?.wallets.map((w) => w.address) ?? [];
    expect(new Set(addresses).size).toBe(3);
    expect(created.data?.wallets.map((w) => w.id)).toEqual(['alpha-1', 'alpha-2', 'alpha-3']);

    const second = await loadHandlers();
    const again = await second.createWalletSwarm({ count: 3, tag: 'alpha' });
    expect(again.data?.wallets.map((w) => w.address)).toEqual(addresses);
  });

  it('continues derivation indexes across swarms instead of reusing them', async () => {
    const handlers = await loadHandlers();

    const a = await handlers.createWalletSwarm({ count: 2, tag: 'a' });
    const b = await handlers.createWalletSwarm({ count: 2, tag: 'b' });

    expect(b.data?.wallets.map((w) => w.id)).toEqual(['b-3', 'b-4']);
    const all = [...(a.data?.wallets ?? []), ...(b.data?.wallets ?? [])].map((w) => w.address);
    expect(new Set(all).size).toBe(4);
  });

  it('lists wallets by tag with on-chain balances', async () => {
    const handlers = await loadHandlers();
    await handlers.createWalletSwarm({ count: 2, tag: 'listed' });
    await handlers.createWalletSwarm({ count: 1, tag: 'other' });

    const listed = await handlers.listWallets({ tag: 'listed' });

    expect(listed.success).toBe(true);
    expect(listed.data).toHaveLength(2);
    for (const wallet of listed.data ?? []) {
      expect(wallet.tags).toEqual(['listed']);
      expect(wallet.balance.sol).toBe('0');
      expect(wallet.balance.solUsd).toBe(0);
    }

    const paged = await handlers.listWallets({ tag: 'listed', limit: 1, offset: 1 });
    expect(paged.data?.map((w) => w.id)).toEqual(['listed-2']);
  });

  it('reports zero SOL balances for fresh wallets', async () => {
    const handlers = await loadHandlers();
    await handlers.createWalletSwarm({ count: 1, tag: 'fresh' });

    const balances = await handlers.getWalletBalances({ tag: 'fresh', includeTokens: false });

    expect(balances.success).toBe(true);
    expect(balances.data).toHaveLength(1);
    expect(balances.data?.[0]?.sol).toBe('0');
    expect(balances.data?.[0]?.tokens).toEqual([]);
  });

  it('validates distribute and consolidate inputs before touching the chain', async () => {
    const handlers = await loadHandlers();
    await handlers.createWalletSwarm({ count: 1, tag: 'inputs' });

    expect(
      (await handlers.distributeFunds({ sourceWalletId: 'master', amountEach: '1' })).error?.code
    ).toBe('MISSING_TARGET');
    expect(
      (await handlers.distributeFunds({ sourceWalletId: 'nope', targetTag: 'inputs', amountEach: '1' }))
        .error?.code
    ).toBe('SOURCE_NOT_FOUND');
    expect(
      (await handlers.distributeFunds({ sourceWalletId: 'master', targetTag: 'inputs', amountEach: '1.5.2' }))
        .error?.code
    ).toBe('INVALID_AMOUNT');
    expect(
      (await handlers.distributeFunds({ sourceWalletId: 'master', targetTag: 'empty', amountEach: '1' }))
        .error?.code
    ).toBe('NO_TARGETS');
    expect(
      (await handlers.consolidateFunds({ targetWalletId: 'master' })).error?.code
    ).toBe('MISSING_SOURCE');
    expect(
      (await handlers.consolidateFunds({ sourceTag: 'inputs', targetWalletId: 'nope' })).error?.code
    ).toBe('TARGET_NOT_FOUND');
  });

  it('deletes empty wallets, protects the master and reports unknown ids', async () => {
    const handlers = await loadHandlers();
    await handlers.createWalletSwarm({ count: 1, tag: 'doomed' });

    expect((await handlers.deleteWallet({ walletId: 'master', force: true })).error?.code).toBe(
      'PROTECTED_WALLET'
    );
    expect((await handlers.deleteWallet({ walletId: 'missing' })).error?.code).toBe('NOT_FOUND');

    const deleted = await handlers.deleteWallet({ walletId: 'doomed-1' });
    expect(deleted.success).toBe(true);
    expect((await handlers.listWallets({ tag: 'doomed' })).data).toEqual([]);
  });
});
