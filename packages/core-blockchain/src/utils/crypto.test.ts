import { describe, it, expect } from 'vitest';
import {
  generateMnemonic,
  validateMnemonic,
  mnemonicToSeed,
  deriveSolanaKeypair,
  deriveEVMPrivateKey,
  encryptPrivateKey,
  decryptPrivateKey,
  validateAddress,
  validateSolanaAddress,
  validateEVMAddress,
  formatUnits,
  parseUnits,
  generateSecureId,
} from './crypto.js';

// Public BIP39 test vector mnemonic (no funds, published in the BIP39 test suite)
const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('mnemonics and derivation', () => {
  it('generates valid mnemonics of the requested strength', () => {
    expect(validateMnemonic(generateMnemonic(128))).toBe(true);
    expect(generateMnemonic(128).split(' ')).toHaveLength(12);
    expect(generateMnemonic(256).split(' ')).toHaveLength(24);
    expect(validateMnemonic('not a real mnemonic phrase')).toBe(false);
  });

  it('derives the well known Solana address for the test vector (m/44h/501h/0h/0h)', async () => {
    const seed = await mnemonicToSeed(MNEMONIC);
    const first = deriveSolanaKeypair(seed, 0);
    expect(first.publicKey).toBe('HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk');
    expect(first.secretKey).toHaveLength(64);
    expect(deriveSolanaKeypair(seed, 1).publicKey).not.toBe(first.publicKey);
  });

  it('derives the well known Ethereum key for the test vector (m/44h/60h/0h/0/0)', async () => {
    const seed = await mnemonicToSeed(MNEMONIC);
    expect(deriveEVMPrivateKey(seed, 0)).toBe(
      '0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727'
    );
    expect(deriveEVMPrivateKey(seed, 1)).not.toBe(deriveEVMPrivateKey(seed, 0));
  });
});

describe('private key encryption', () => {
  const password = 'correct horse battery staple';

  it('round-trips a Uint8Array key', async () => {
    const key = new Uint8Array(Array.from({ length: 64 }, (_, i) => i));
    const blob = await encryptPrivateKey(key, password);
    expect(Array.from(await decryptPrivateKey(blob, password))).toEqual(Array.from(key));
  });

  it('round-trips a hex string key', async () => {
    const hex = '0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727';
    const blob = await encryptPrivateKey(hex, password);
    const out = await decryptPrivateKey(blob, password);
    expect('0x' + Buffer.from(out).toString('hex')).toBe(hex);
  });

  it('uses a fresh salt and IV every time', async () => {
    const key = new Uint8Array(32).fill(7);
    expect(await encryptPrivateKey(key, password)).not.toBe(await encryptPrivateKey(key, password));
  });

  it('rejects the wrong password and tampered ciphertext', async () => {
    const blob = await encryptPrivateKey(new Uint8Array(32).fill(9), password);
    await expect(decryptPrivateKey(blob, 'wrong password')).rejects.toThrow();
    const bytes = Buffer.from(blob, 'base64');
    bytes[bytes.length - 1] ^= 0xff;
    await expect(decryptPrivateKey(bytes.toString('base64'), password)).rejects.toThrow();
  });
});

describe('address validation', () => {
  it('accepts and rejects Solana addresses', () => {
    expect(validateSolanaAddress('So11111111111111111111111111111111111111112')).toBe(true);
    expect(validateSolanaAddress('too-short')).toBe(false);
    expect(validateSolanaAddress('0OIl')).toBe(false);
  });

  it('accepts and rejects EVM addresses', () => {
    expect(validateEVMAddress('0x9858EfFD232B4033E47d90003D41EC34EcaEda94')).toBe(true);
    expect(validateEVMAddress('0x1234')).toBe(false);
    expect(validateEVMAddress('9858EfFD232B4033E47d90003D41EC34EcaEda94')).toBe(false);
  });

  it('dispatches on the address type', () => {
    expect(validateAddress('0x9858EfFD232B4033E47d90003D41EC34EcaEda94', 'evm')).toBe(true);
    expect(validateAddress('0x9858EfFD232B4033E47d90003D41EC34EcaEda94', 'solana')).toBe(false);
  });
});

describe('unit conversion', () => {
  it('formats smallest units without trailing zeros', () => {
    expect(formatUnits(1_500_000_000n, 9)).toBe('1.5');
    expect(formatUnits(1_000_000_000n, 9)).toBe('1');
    expect(formatUnits(1n, 9)).toBe('0.000000001');
    expect(formatUnits(0n, 6)).toBe('0');
  });

  it('parses human amounts and truncates beyond the supported decimals', () => {
    expect(parseUnits('1.5', 9)).toBe(1_500_000_000n);
    expect(parseUnits('2', 6)).toBe(2_000_000n);
    expect(parseUnits('0.1234567', 6)).toBe(123_456n);
  });

  it('round-trips parse and format', () => {
    expect(formatUnits(parseUnits('123.456789', 6), 6)).toBe('123.456789');
  });
});

describe('generateSecureId', () => {
  it('returns hex of twice the byte length and never repeats', () => {
    const id = generateSecureId(16);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(generateSecureId(16)).not.toBe(id);
  });
});
