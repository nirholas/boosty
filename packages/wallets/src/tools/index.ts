/**
 * Tools index - export all wallet tools
 */

import { getWalletPortfolio, getWalletPortfolioDefinition } from './getWalletPortfolio';
import { getTokenBalances, getTokenBalancesDefinition } from './getTokenBalances';
import { getNFTs, getNFTsDefinition } from './getNFTs';
import { getDeFiPositions, getDeFiPositionsDefinition } from './getDeFiPositions';
import { getApprovals, getApprovalsDefinition } from './getApprovals';
import { getWalletHistory, getWalletHistorySchema } from './getWalletHistory';
import { resolveENS, resolveENSSchema } from './resolveENS';

export {
  getWalletPortfolio,
  getWalletPortfolioDefinition,
  getWalletPortfolioSchema,
  type GetWalletPortfolioInput,
  type GetWalletPortfolioOutput,
} from './getWalletPortfolio';

export {
  getTokenBalances,
  getTokenBalancesDefinition,
  getTokenBalancesSchema,
  type GetTokenBalancesInput,
  type GetTokenBalancesOutput,
} from './getTokenBalances';

export {
  getNFTs,
  getNFTsDefinition,
  getNFTsSchema,
  type GetNFTsInput,
  type GetNFTsOutput,
} from './getNFTs';

export {
  getDeFiPositions,
  getDeFiPositionsDefinition,
  getDeFiPositionsSchema,
  type GetDeFiPositionsInput,
  type GetDeFiPositionsOutput,
} from './getDeFiPositions';

export {
  getApprovals,
  getApprovalsDefinition,
  getApprovalsSchema,
  type GetApprovalsInput,
  type GetApprovalsOutput,
} from './getApprovals';

export {
  getWalletHistory,
  getWalletHistorySchema,
  getWalletHistoryDefinition,
} from './getWalletHistory';

export {
  resolveENS,
  resolveENSSchema,
  resolveENSDefinition,
} from './resolveENS';

// All tool definitions for registration
export const walletToolDefinitions = [
  { definition: getWalletPortfolioDefinition, handler: getWalletPortfolio },
  { definition: getTokenBalancesDefinition, handler: getTokenBalances },
  { definition: getNFTsDefinition, handler: getNFTs },
  { definition: getDeFiPositionsDefinition, handler: getDeFiPositions },
  { definition: getApprovalsDefinition, handler: getApprovals },
  { definition: { name: 'getWalletHistory', schema: getWalletHistorySchema }, handler: getWalletHistory },
  { definition: { name: 'resolveENS', schema: resolveENSSchema }, handler: resolveENS },
];
