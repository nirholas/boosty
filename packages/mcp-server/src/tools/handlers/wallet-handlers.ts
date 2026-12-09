/**
 * Tool Handlers - Wallet Operations
 * Real integration with @boosty/mcp-wallet-manager
 *
 * Wallets are derived deterministically from the BIP39 mnemonic in
 * MASTER_MNEMONIC (account 0 is the master wallet, swarm wallets start at
 * account 1). Their secret keys are encrypted in the wallet-manager key vault
 * with MASTER_PASSWORD (or ENCRYPTION_KEY). The wallet registry is in memory:
 * after a restart the same mnemonic re-derives the same addresses.
 */

import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import type {
  WalletSwarmResult,
  WalletBalanceResult,
  FundDistributionResult,
  ConsolidationResult,
  WalletInfo,
  ToolResult,
} from '../../types.js';
import { logger } from '../../utils/logger.js';
import {
  hdWalletFactory,
  keyVault,
  getWalletBalance,
  createFundDistributor,
  createTransactionSigner,
  consolidateSolSequential,
  WalletManagerError,
  type MasterWallet,
  type TransactionSignerImpl,
} from '@boosty/mcp-wallet-manager';

const MASTER_WALLET_ID = 'master';
const MASTER_TAG = 'master';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const PRICE_API_URL = 'https://lite-api.jup.ag/price/v3';
const PRICE_TTL_MS = 60_000;
const MAX_ACCOUNTS_PER_RPC_CALL = 100;
/** Default SOL left behind in each source wallet when consolidating */
const DEFAULT_LEAVE_MINIMUM_SOL = '0.005';

/** An error with a stable, caller-facing code */
class WalletToolError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'WalletToolError';
  }
}

function failure<T>(fallbackCode: string, error: unknown): ToolResult<T> {
  if (error instanceof WalletToolError || error instanceof WalletManagerError) {
    return { success: false, error: { code: error.code, message: error.message } };
  }
  return {
    success: false,
    error: {
      code: fallbackCode,
      message: error instanceof Error ? error.message : 'Unknown error',
    },
  };
}

// ===========================================
// CONNECTION AND PRICE
// ===========================================

let connection: Connection | null = null;

function getConnection(): Connection {
  if (!connection) {
    const rpcUrl =
      process.env.SOLANA_RPC_URL ||
      process.env.HELIUS_RPC_URL ||
      'https://api.mainnet-beta.solana.com';
    connection = new Connection(rpcUrl, 'confirmed');
  }
  return connection;
}

let cachedSolPrice: { usd: number; fetchedAt: number } | null = null;

/**
 * Current SOL/USD price from the Jupiter price API, cached for a minute.
 * Returns 0 (and logs) when the price service cannot be reached, so balance
 * queries still succeed; the lamport balances are always exact.
 */
async function getSolUsdPrice(): Promise<number> {
  if (cachedSolPrice && Date.now() - cachedSolPrice.fetchedAt < PRICE_TTL_MS) {
    return cachedSolPrice.usd;
  }
  try {
    const response = await fetch(`${PRICE_API_URL}?ids=${WSOL_MINT}`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      throw new Error(`price API responded ${response.status}`);
    }
    const body = (await response.json()) as Record<string, { usdPrice?: number } | undefined>;
    const usd = body[WSOL_MINT]?.usdPrice;
    if (typeof usd !== 'number' || !Number.isFinite(usd)) {
      throw new Error('price API returned no SOL price');
    }
    cachedSolPrice = { usd, fetchedAt: Date.now() };
    return usd;
  } catch (error) {
    logger.warn({ error }, 'Could not fetch SOL/USD price');
    return cachedSolPrice?.usd ?? 0;
  }
}

// ===========================================
// AMOUNT HELPERS
// ===========================================

function lamportsToSol(lamports: bigint): string {
  const whole = lamports / BigInt(LAMPORTS_PER_SOL);
  const fraction = (lamports % BigInt(LAMPORTS_PER_SOL)).toString().padStart(9, '0');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole.toString();
}

/** Parse a decimal SOL amount ("0.05") into lamports without float rounding */
function solToLamports(value: string | number, field: string): bigint {
  const text = String(value).trim();
  if (!/^\d+(\.\d{1,9})?$/.test(text)) {
    throw new WalletToolError(
      'INVALID_AMOUNT',
      `${field} must be a non-negative SOL amount with at most 9 decimals, got "${text}"`
    );
  }
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(whole) * BigInt(LAMPORTS_PER_SOL) + BigInt(fraction.padEnd(9, '0'));
}

// ===========================================
// WALLET CONTEXT AND REGISTRY
// ===========================================

interface RegistryEntry {
  address: string;
  derivationIndex: number;
  tags: string[];
  createdAt: Date;
}

interface WalletContext {
  master: MasterWallet;
  password: string;
  signer: TransactionSignerImpl;
}

const walletRegistry = new Map<string, RegistryEntry>();
let nextDerivationIndex = 1;
let contextPromise: Promise<WalletContext> | null = null;

/**
 * Store a derived wallet's secret key in the vault, register it with the
 * signer and record it in the registry.
 */
async function provisionWallet(
  ctx: WalletContext,
  walletId: string,
  derivationIndex: number,
  tags: string[]
): Promise<RegistryEntry> {
  const derived = await hdWalletFactory.deriveWallet(ctx.master, derivationIndex);
  const secretKey = await hdWalletFactory.getSecretKey(ctx.master, derivationIndex);
  try {
    await keyVault.storeKey(walletId, secretKey, ctx.password);
  } finally {
    secretKey.fill(0);
  }
  ctx.signer.registerWallet(walletId, derived.address);

  const entry: RegistryEntry = {
    address: derived.address,
    derivationIndex,
    tags,
    createdAt: new Date(),
  };
  walletRegistry.set(walletId, entry);
  return entry;
}

async function initContext(): Promise<WalletContext> {
  const mnemonic = process.env.MASTER_MNEMONIC;
  if (!mnemonic) {
    throw new WalletToolError(
      'MASTER_MNEMONIC_MISSING',
      'MASTER_MNEMONIC is not set. Wallet tools derive every wallet from this BIP39 mnemonic ' +
        'so the same addresses come back after a restart. Set it in the server environment.'
    );
  }

  const password = process.env.MASTER_PASSWORD || process.env.ENCRYPTION_KEY;
  if (!password) {
    throw new WalletToolError(
      'MASTER_PASSWORD_MISSING',
      'MASTER_PASSWORD (or ENCRYPTION_KEY) is not set. It encrypts wallet keys in the vault.'
    );
  }

  const master = await hdWalletFactory.createMasterWallet(mnemonic);
  const signer = createTransactionSigner({ keyVault });
  const ctx: WalletContext = { master, password, signer };
  await provisionWallet(ctx, MASTER_WALLET_ID, 0, [MASTER_TAG]);
  logger.info({ address: master.publicKey }, 'Loaded master wallet');
  return ctx;
}

function getContext(): Promise<WalletContext> {
  if (!contextPromise) {
    contextPromise = initContext().catch((error: unknown) => {
      contextPromise = null;
      throw error;
    });
  }
  return contextPromise;
}

function requireWallet(walletId: string, code: string): RegistryEntry {
  const entry = walletRegistry.get(walletId);
  if (!entry) {
    throw new WalletToolError(code, `Wallet ${walletId} not found`);
  }
  return entry;
}

function walletsWithTag(tag: string): string[] {
  return [...walletRegistry.entries()]
    .filter(([, entry]) => entry.tags.includes(tag))
    .map(([id]) => id);
}

function getAddress(walletId: string): Promise<string> {
  return Promise.resolve(requireWallet(walletId, 'WALLET_NOT_FOUND').address);
}

/** SOL balances in lamports for many addresses, batched into few RPC calls */
async function fetchLamports(addresses: string[]): Promise<bigint[]> {
  const conn = getConnection();
  const balances: bigint[] = [];
  for (let i = 0; i < addresses.length; i += MAX_ACCOUNTS_PER_RPC_CALL) {
    const chunk = addresses.slice(i, i + MAX_ACCOUNTS_PER_RPC_CALL);
    const accounts = await conn.getMultipleAccountsInfo(chunk.map((a) => new PublicKey(a)));
    for (const account of accounts) {
      balances.push(BigInt(account?.lamports ?? 0));
    }
  }
  return balances;
}

// ===========================================
// HANDLERS
// ===========================================

/**
 * Create a swarm of wallets using HD derivation
 */
export async function createWalletSwarm(args: {
  count: number;
  tag?: string;
  fundEach?: number;
}): Promise<ToolResult<WalletSwarmResult>> {
  logger.info({ args }, 'Creating wallet swarm');

  if (!Number.isInteger(args.count) || args.count < 1 || args.count > 1000) {
    return {
      success: false,
      error: {
        code: 'INVALID_COUNT',
        message: 'Wallet count must be a whole number between 1 and 1000',
      },
    };
  }

  const created: string[] = [];
  let ctx: WalletContext | undefined;

  try {
    ctx = await getContext();
    const tag = args.tag || `swarm-${Date.now()}`;
    const fundEachLamports =
      args.fundEach && args.fundEach > 0 ? solToLamports(args.fundEach, 'fundEach') : 0n;

    const startIndex = nextDerivationIndex;
    nextDerivationIndex += args.count;

    const wallets: { id: string; address: string }[] = [];
    for (let i = 0; i < args.count; i++) {
      const index = startIndex + i;
      const walletId = `${tag}-${index}`;
      const entry = await provisionWallet(ctx, walletId, index, [tag]);
      created.push(walletId);
      wallets.push({ id: walletId, address: entry.address });
    }

    let totalFunded = 0n;
    if (fundEachLamports > 0n) {
      const distributor = createFundDistributor({
        connection: getConnection(),
        signTransaction: (id, tx, pwd) => ctx!.signer.signTransaction(id, tx, pwd),
        getAddress,
        password: ctx.password,
      });
      const funding = await distributor.distributeSol({
        sourceWalletId: MASTER_WALLET_ID,
        destinationWalletIds: wallets.map((w) => w.id),
        totalAmount: fundEachLamports * BigInt(args.count),
        distribution: 'even',
      });
      totalFunded = funding.totalDistributed;
      if (funding.failedCount > 0) {
        logger.warn(
          { failed: funding.failedCount, succeeded: funding.successCount },
          'Some swarm wallets could not be funded'
        );
      }
    }

    logger.info({ count: args.count, tag }, 'Created wallet swarm');

    return {
      success: true,
      data: {
        count: args.count,
        tag,
        wallets,
        totalFunded: lamportsToSol(totalFunded),
      },
    };
  } catch (error) {
    // Do not leave wallets registered that the caller was never told about.
    // Their keys stay re-derivable from MASTER_MNEMONIC by index, so nothing
    // that was already funded is lost.
    if (ctx) {
      for (const walletId of created) {
        walletRegistry.delete(walletId);
        await keyVault.deleteKey(walletId, ctx.password).catch(() => undefined);
      }
    }
    logger.error({ error, args }, 'Failed to create wallet swarm');
    return failure('CREATE_FAILED', error);
  }
}

/**
 * Get balances for specified wallets
 */
export async function getWalletBalances(args: {
  walletIds?: string[];
  tag?: string;
  includeTokens?: boolean;
}): Promise<ToolResult<WalletBalanceResult[]>> {
  logger.info({ args }, 'Getting wallet balances');

  try {
    await getContext();

    let ids: string[];
    if (args.walletIds && args.walletIds.length > 0) {
      ids = args.walletIds.filter((id) => walletRegistry.has(id));
    } else if (args.tag) {
      ids = walletsWithTag(args.tag);
    } else {
      ids = [...walletRegistry.keys()];
    }

    if (ids.length === 0) {
      return { success: true, data: [] };
    }

    const includeTokens = args.includeTokens !== false;
    const solPrice = await getSolUsdPrice();
    const conn = getConnection();

    const results = await Promise.all(
      ids.map(async (walletId): Promise<WalletBalanceResult> => {
        const address = requireWallet(walletId, 'WALLET_NOT_FOUND').address;
        const balance = await getWalletBalance(conn, address, solPrice);
        const tokens = includeTokens
          ? balance.tokens.map((t) => ({
              mint: t.mint,
              symbol: t.symbol,
              balance: t.uiAmount.toString(),
              valueUsd: t.usdValue ?? 0,
            }))
          : [];
        return {
          walletId,
          address,
          sol: lamportsToSol(balance.sol),
          solUsd: balance.solUsd,
          tokens,
          totalValueUsd: includeTokens
            ? balance.totalValueUsd
            : balance.solUsd,
        };
      })
    );

    return { success: true, data: results };
  } catch (error) {
    logger.error({ error, args }, 'Failed to get wallet balances');
    return failure('BALANCE_FAILED', error);
  }
}

/**
 * Distribute funds from source to target wallets
 */
export async function distributeFunds(args: {
  sourceWalletId: string;
  targetWalletIds?: string[];
  targetTag?: string;
  amountEach: string;
}): Promise<ToolResult<FundDistributionResult>> {
  logger.info({ args }, 'Distributing funds');

  if (!args.targetWalletIds && !args.targetTag) {
    return {
      success: false,
      error: {
        code: 'MISSING_TARGET',
        message: 'Must specify either targetWalletIds or targetTag',
      },
    };
  }

  try {
    const ctx = await getContext();
    requireWallet(args.sourceWalletId, 'SOURCE_NOT_FOUND');
    const amountEach = solToLamports(args.amountEach, 'amountEach');
    if (amountEach === 0n) {
      throw new WalletToolError('INVALID_AMOUNT', 'amountEach must be greater than zero');
    }

    const targetIds = (
      args.targetWalletIds
        ? args.targetWalletIds.filter((id) => walletRegistry.has(id))
        : walletsWithTag(args.targetTag as string)
    ).filter((id) => id !== args.sourceWalletId);

    if (targetIds.length === 0) {
      throw new WalletToolError('NO_TARGETS', 'No target wallets found');
    }

    const distributor = createFundDistributor({
      connection: getConnection(),
      signTransaction: (id, tx, pwd) => ctx.signer.signTransaction(id, tx, pwd),
      getAddress,
      password: ctx.password,
    });
    const result = await distributor.distributeSol({
      sourceWalletId: args.sourceWalletId,
      destinationWalletIds: targetIds,
      totalAmount: amountEach * BigInt(targetIds.length),
      distribution: 'even',
    });

    const distributions = result.transfers.map((transfer) => ({
      walletId: transfer.destinationWalletId,
      address: walletRegistry.get(transfer.destinationWalletId)?.address ?? '',
      amount: lamportsToSol(transfer.amount),
      signature: transfer.signature ?? '',
      status: transfer.success ? ('success' as const) : ('failed' as const),
      ...(transfer.error ? { error: transfer.error } : {}),
    }));

    return {
      success: true,
      data: {
        sourceWallet: args.sourceWalletId,
        distributions,
        totalDistributed: lamportsToSol(result.totalDistributed),
        successCount: result.successCount,
        failCount: result.failedCount,
      },
    };
  } catch (error) {
    logger.error({ error, args }, 'Failed to distribute funds');
    return failure('DISTRIBUTE_FAILED', error);
  }
}

/**
 * Consolidate funds from multiple wallets to a target
 */
export async function consolidateFunds(args: {
  sourceWalletIds?: string[];
  sourceTag?: string;
  targetWalletId: string;
  leaveMinimum?: string;
}): Promise<ToolResult<ConsolidationResult>> {
  logger.info({ args }, 'Consolidating funds');

  if (!args.sourceWalletIds && !args.sourceTag) {
    return {
      success: false,
      error: {
        code: 'MISSING_SOURCE',
        message: 'Must specify either sourceWalletIds or sourceTag',
      },
    };
  }

  try {
    const ctx = await getContext();
    const target = requireWallet(args.targetWalletId, 'TARGET_NOT_FOUND');
    const leaveMinimum = solToLamports(
      args.leaveMinimum ?? DEFAULT_LEAVE_MINIMUM_SOL,
      'leaveMinimum'
    );

    const sourceIds = (
      args.sourceWalletIds
        ? args.sourceWalletIds.filter((id) => walletRegistry.has(id))
        : walletsWithTag(args.sourceTag as string)
    ).filter((id) => id !== args.targetWalletId);

    if (sourceIds.length === 0) {
      throw new WalletToolError('NO_SOURCES', 'No source wallets found');
    }

    const result = await consolidateSolSequential(
      getConnection(),
      sourceIds,
      target.address,
      (id, tx, pwd) => ctx.signer.signTransaction(id, tx, pwd),
      getAddress,
      ctx.password,
      leaveMinimum
    );

    const consolidations = result.results.map((r) => ({
      sourceWalletId: r.walletId,
      sourceAddress: walletRegistry.get(r.walletId)?.address ?? '',
      amount: lamportsToSol(r.amount),
      signature: r.signature ?? '',
      status: r.success ? ('success' as const) : ('failed' as const),
      ...(r.error ? { error: r.error } : {}),
    }));

    return {
      success: true,
      data: {
        targetWallet: args.targetWalletId,
        consolidations,
        totalConsolidated: lamportsToSol(result.totalConsolidated),
        successCount: result.successCount,
        failCount: result.failedCount,
      },
    };
  } catch (error) {
    logger.error({ error, args }, 'Failed to consolidate funds');
    return failure('CONSOLIDATE_FAILED', error);
  }
}

/**
 * List wallets with optional filtering
 */
export async function listWallets(args: {
  tag?: string;
  limit?: number;
  offset?: number;
}): Promise<ToolResult<WalletInfo[]>> {
  logger.info({ args }, 'Listing wallets');

  try {
    await getContext();
    const limit = args.limit && args.limit > 0 ? args.limit : 100;
    const offset = args.offset && args.offset > 0 ? args.offset : 0;

    const page = [...walletRegistry.entries()]
      .filter(([, entry]) => !args.tag || entry.tags.includes(args.tag))
      .slice(offset, offset + limit);

    if (page.length === 0) {
      return { success: true, data: [] };
    }

    const [lamports, solPrice] = await Promise.all([
      fetchLamports(page.map(([, entry]) => entry.address)),
      getSolUsdPrice(),
    ]);

    const wallets: WalletInfo[] = page.map(([id, entry], i) => {
      const balance = lamports[i] ?? 0n;
      return {
        id,
        address: entry.address,
        tags: entry.tags,
        balance: {
          sol: lamportsToSol(balance),
          solUsd: (Number(balance) / LAMPORTS_PER_SOL) * solPrice,
        },
        createdAt: entry.createdAt.toISOString(),
      };
    });

    return { success: true, data: wallets };
  } catch (error) {
    logger.error({ error, args }, 'Failed to list wallets');
    return failure('LIST_FAILED', error);
  }
}

/**
 * Delete a wallet from the registry and the key vault
 */
export async function deleteWallet(args: {
  walletId: string;
  force?: boolean;
}): Promise<ToolResult<{ deleted: boolean; walletId: string }>> {
  logger.info({ args }, 'Deleting wallet');

  try {
    const ctx = await getContext();

    if (args.walletId === MASTER_WALLET_ID) {
      throw new WalletToolError(
        'PROTECTED_WALLET',
        'The master wallet funds the swarm and cannot be deleted'
      );
    }

    const entry = requireWallet(args.walletId, 'NOT_FOUND');

    if (!args.force) {
      const [lamports] = await fetchLamports([entry.address]);
      if (lamports && lamports > 0n) {
        throw new WalletToolError(
          'HAS_BALANCE',
          `Wallet has ${lamportsToSol(lamports)} SOL. Use force=true to delete anyway.`
        );
      }
    }

    await keyVault.deleteKey(args.walletId, ctx.password);
    walletRegistry.delete(args.walletId);

    logger.info({ walletId: args.walletId }, 'Wallet deleted');

    return { success: true, data: { deleted: true, walletId: args.walletId } };
  } catch (error) {
    logger.error({ error, args }, 'Failed to delete wallet');
    return failure('DELETE_FAILED', error);
  }
}
