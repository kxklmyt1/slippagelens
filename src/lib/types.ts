export type SwapSide = 'buy' | 'sell';

export type BenchmarkSource =
  | 'prior_interval_close'
  | 'execution_interval_open'
  | 'unavailable';

export type BenchmarkTimeframe = '1s' | '1m' | null;

export type RiskFlag =
  | 'SEVERE_SLIPPAGE'
  | 'HIGH_SLIPPAGE'
  | 'LOW_LIQUIDITY_POOL'
  | 'INSUFFICIENT_BENCHMARK_DATA'
  | 'STALE_BENCHMARK'
  | 'DECIMAL_MISMATCH'
  | 'MULTI_HOP_LEG'
  | 'DUST_TRADE'
  | 'OUTLIER_SLIPPAGE'
  | 'ANOMALOUS_TRADE';

/** [timestampSec, open, high, low, close, volume] */
export type OhlcvCandle = [number, number, number, number, number, number];

export interface RawWalletTrade {
  id: string;
  poolAddress: string;
  poolDex: string;
  blockNumber: number;
  blockTimestamp: string;
  txHash: string;
  txFromAddress: string;
  kind: SwapSide;
  fromTokenAddress: string;
  toTokenAddress: string;
  fromTokenAmount: number;
  toTokenAmount: number;
  priceFromInUsd: number;
  priceToInUsd: number;
  priceFromInCurrencyToken: number;
  priceToInCurrencyToken: number;
  volumeInUsd: number;
  isAnomalous: boolean;
}

export interface TokenMetadata {
  address: string;
  symbol: string;
  name: string;
  decimals: number | null;
  imageUrl: string | null;
  priceUsd: number | null;
}

export interface PoolMetadata {
  address: string;
  name: string;
  dex: string;
  reserveInUsd: number | null;
  poolFeePercentage: number | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  baseSymbol: string | null;
  quoteSymbol: string | null;
}

export interface SwapTokenDetail {
  address: string;
  symbol: string;
  name: string;
  decimals: number | null;
  amount: number;
  imageUrl: string | null;
}

export interface AuditedSwap {
  id: string;
  txHash: string;
  solscanUrl: string;
  blockNumber: number;
  timestampIso: string;
  timestampSec: number;
  poolAddress: string;
  poolName: string;
  dex: string;
  poolReserveUsd: number | null;
  poolFeePercentage: number | null;
  side: SwapSide;
  reportedKind: SwapSide;
  sideCorrected: boolean;
  baseToken: SwapTokenDetail;
  quoteToken: SwapTokenDetail;
  volumeUsd: number;
  fillPriceInQuote: number;
  fillPriceUsd: number;
  benchmarkPriceInQuote: number | null;
  benchmarkPriceUsd: number | null;
  benchmarkTimestampSec: number | null;
  benchmarkTimestampIso: string | null;
  benchmarkTimeframe: BenchmarkTimeframe;
  benchmarkSource: BenchmarkSource;
  benchmarkLagSec: number | null;
  isStaleBenchmark: boolean;
  slippageBps: number | null;
  slippagePct: number | null;
  slippageCostUsd: number | null;
  cumulativeSlippageCostUsd: number;
  poolFeeBps: number | null;
  estimatedFeeDragUsd: number | null;
  feeNote: string;
  txLegCount: number;
  txLegIndex: number;
  isDust: boolean;
  isOutlier: boolean;
  isAnomalous: boolean;
  decimalCheckPassed: boolean;
  riskFlags: RiskFlag[];
  methodologyNote: string;
}

export interface WorstSwapSummary {
  id: string;
  txHash: string;
  solscanUrl: string;
  poolName: string;
  side: SwapSide;
  volumeUsd: number;
  slippageBps: number;
  slippageCostUsd: number;
  timestampIso: string;
}

export type ExecutionGradeLetter = 'A' | 'B' | 'C' | 'D' | 'F' | 'N/A';

export interface ExecutionGrade {
  letter: ExecutionGradeLetter;
  label: string;
  insight: string;
  lowLiquidityLossSharePct: number | null;
  multiHopLossSharePct: number | null;
}

export interface AmmSplitEstimate {
  poolReserveUsd: number;
  plannedOrderUsd: number;
  targetMaxImpactBps: number;
  singleSwapImpactBps: number;
  singleSwapEstCostUsd: number;
  maxClipUsd: number;
  recommendedClips: number;
  clipSizeUsd: number;
  perClipImpactBps: number;
  estimatedSavedBps: number;
  tooThinWarning: boolean;
}

export interface AlternativePoolInfo {
  address: string;
  name: string;
  dex: string;
  reserveInUsd: number;
  volume24hUsd: number;
}

export interface CrossPoolComparison {
  tokenAddress: string;
  currentPoolAddress: string | null;
  currentReserveUsd: number | null;
  verdict: 'deeper_pool_available' | 'already_deepest' | 'no_alternatives';
  bestAlternative: AlternativePoolInfo | null;
  depthMultiple: number | null;
  pools: AlternativePoolInfo[];
  summary: string;
}

export interface AuditSummary {
  totalSwapsAudited: number;
  uniqueTransactions: number;
  multiHopTransactions: number;
  benchmarkedSwaps: number;
  nonDustEligibleCount: number;
  missingBenchmarkCount: number;
  staleBenchmarkCount: number;
  decimalMismatchCount: number;
  dustTradeCount: number;
  outlierCount: number;
  totalAuditedVolumeUsd: number;
  rawLegVolumeUsd: number;
  totalHiddenSlippageCostUsd: number;
  totalAdverseSlippageCostUsd: number;
  medianSlippageBps: number | null;
  volumeWeightedAvgSlippageBps: number | null;
  effectiveDragBps: number | null;
  simpleMeanSlippageBps: number | null;
  totalKnownPoolFeeUsd: number;
  poolsWithFeeMetadata: number;
  worstSwap: WorstSwapSummary | null;
  highRiskFillCount: number;
  severeSlippageCount: number;
  lowLiquidityFillCount: number;
  secondLevelBenchmarkCount: number;
  minuteLevelBenchmarkCount: number;
  executionGrade: ExecutionGrade;
}

export interface AuditMethodology {
  benchmarkRule: string;
  costFormulaRule: string;
  volumeDeduplicationRule: string;
  dustThresholdUsd: number;
  outlierThresholdBps: number;
  lowLiquidityThresholdUsd: number;
  disclaimer: string;
}

export interface AuditResponse {
  wallet: string;
  network: 'solana';
  queryWindow: '7d' | '30d';
  auditedAtIso: string;
  cached: boolean;
  apiCallCount: number;
  warnings: string[];
  summary: AuditSummary;
  swaps: AuditedSwap[];
  methodology: AuditMethodology;
}

export interface DemoWalletProfile {
  address: string;
  label: string;
  tag: string;
  description: string;
}
