import { describe, it, expect, vi } from 'vitest';
import { Keypair, PublicKey } from '@solana/web3.js';
import { deriveDlmmPoolAddress, getDlmmPoolInfo } from './meteora.js';
import { CONSTANTS } from '../types.js';

const PROGRAM = new PublicKey(CONSTANTS.METEORA_DLMM_PROGRAM);

function buildLbPair(fields: {
  activeId: number;
  binStep: number;
  tokenX: PublicKey;
  tokenY: PublicKey;
  reserveX: PublicKey;
  reserveY: PublicKey;
}): Buffer {
  const data = Buffer.alloc(904);
  data.writeInt32LE(fields.activeId, 76);
  data.writeUInt16LE(fields.binStep, 80);
  fields.tokenX.toBuffer().copy(data, 88);
  fields.tokenY.toBuffer().copy(data, 120);
  fields.reserveX.toBuffer().copy(data, 152);
  fields.reserveY.toBuffer().copy(data, 184);
  return data;
}

describe('deriveDlmmPoolAddress', () => {
  it('does not depend on the order the tokens are given in', () => {
    const a = Keypair.generate().publicKey;
    const b = Keypair.generate().publicKey;
    expect(deriveDlmmPoolAddress(a, b, 25).toBase58()).toBe(deriveDlmmPoolAddress(b, a, 25).toBase58());
  });

  it('differs per bin step', () => {
    const a = Keypair.generate().publicKey;
    const b = Keypair.generate().publicKey;
    expect(deriveDlmmPoolAddress(a, b, 10).toBase58()).not.toBe(deriveDlmmPoolAddress(a, b, 20).toBase58());
  });
});

describe('getDlmmPoolInfo', () => {
  const tokenX = Keypair.generate().publicKey;
  const tokenY = Keypair.generate().publicKey;
  const reserveX = Keypair.generate().publicKey;
  const reserveY = Keypair.generate().publicKey;
  const poolId = Keypair.generate().publicKey.toBase58();

  it('decodes the LbPair account and reads the live reserve balances', async () => {
    const data = buildLbPair({ activeId: -1234, binStep: 25, tokenX, tokenY, reserveX, reserveY });
    const connection = {
      getAccountInfo: vi.fn(async () => ({ owner: PROGRAM, data })),
      getTokenAccountBalance: vi.fn(async (key: PublicKey) => ({
        value: { amount: key.equals(reserveX) ? '111' : '222' },
      })),
    };

    const info = await getDlmmPoolInfo(connection as never, poolId);
    expect(info).toEqual({
      tokenX: tokenX.toBase58(),
      tokenY: tokenY.toBase58(),
      binStep: 25,
      activeId: -1234,
      reserveX: '111',
      reserveY: '222',
    });
  });

  it('returns null when the account is missing', async () => {
    const connection = { getAccountInfo: vi.fn(async () => null) };
    await expect(getDlmmPoolInfo(connection as never, poolId)).resolves.toBeNull();
  });

  it('returns null for accounts owned by another program', async () => {
    const data = buildLbPair({ activeId: 0, binStep: 1, tokenX, tokenY, reserveX, reserveY });
    const connection = { getAccountInfo: vi.fn(async () => ({ owner: Keypair.generate().publicKey, data })) };
    await expect(getDlmmPoolInfo(connection as never, poolId)).resolves.toBeNull();
  });

  it('returns null when the account is too short to be an LbPair', async () => {
    const connection = { getAccountInfo: vi.fn(async () => ({ owner: PROGRAM, data: Buffer.alloc(100) })) };
    await expect(getDlmmPoolInfo(connection as never, poolId)).resolves.toBeNull();
  });
});
