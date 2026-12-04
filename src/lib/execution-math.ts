import type {
  AlternativePoolInfo,
  AmmSplitEstimate,
  AuditMethodology,
  AuditSummary,
  AuditedSwap,
  BenchmarkSource,
  BenchmarkTimeframe,
  CrossPoolComparison,
  ExecutionGrade,
  ExecutionGradeLetter,
  OhlcvCandle,
  PoolMetadata,
  RawWalletTrade,
  RiskFlag,
  SwapSide,
  TokenMetadata,
} from './types';

export const HIGH_SLIPPAGE_BPS = 200;
export const SEVERE_SLIPPAGE_BPS = 500;
export const LOW_LIQUIDITY_THRESHOLD_USD = 50_000;
export const DUST_THRESHOLD_USD = 5;
export const OUTLIER_SLIPPAGE_BPS = 5_000;

/** Strict freshness bounds by OHLCV granularity */
export const MAX_1S_LAG_SEC = 60;
export const MAX_1M_LAG_SEC = 600;
/** Extended window for quiet pools; rows in (600s, 3600s] are tagged STALE_BENCHMARK and isolated from KPIs */
export const MAX_STALE_LAG_SEC = 3_600;

export interface BenchmarkLookupResult {
  priceInQuote: number;
  /** Effective timestamp represented by the price (candle end for prior close, candle start for open) */
  timestampSec: number;
  timeframe: Exclude<BenchmarkTimeframe, null>;
  source: Exclude<BenchmarkSource, 'unavailable'>;
  lagSec: number;
  isStale: boolean;
}

export interface ResolvedTradeOrientation {
  side: SwapSide;
  sideCorrected: boolean;
  baseAddress: string;
  quoteAddress: string;
  baseAmount: number;
  quoteAmount: number;
  quotePriceUsd: number;
  reportedBasePriceUsd: number;
  matchedPoolTokens: boolean;
}

export type ChronologicalSortable = Pick<
  AuditedSwap,
  'timestampSec' | 'blockNumber' | 'txHash' | 'txLegIndex' | 'id'
>;

/**
 * Deterministic oldest-to-newest comparator shared by cumulative cost calculation
 * and the cumulative chart so same-second Solana slots never reverse order.
 */
export function compareSwapsChronological(
  a: ChronologicalSortable,
  b: ChronologicalSortable,
): number {
  if (a.timestampSec !== b.timestampSec) return a.timestampSec - b.timestampSec;
  if (a.blockNumber !== b.blockNumber) return a.blockNumber - b.blockNumber;
  if (a.txHash !== b.txHash) return a.txHash.localeCompare(b.txHash);
  if (a.txLegIndex !== b.txLegIndex) return a.txLegIndex - b.txLegIndex;
  return a.id.localeCompare(b.id);
}

/**
 * Returns true if a swap row is eligible for summary KPIs and the cumulative curve
 * (excludes unbenchmarked, stale benchmarks, extreme outliers, and decimal mismatches).
 */
export function isSwapEligibleForStats(
  swap: Pick<
    AuditedSwap,
    'slippageBps' | 'slippageCostUsd' | 'isOutlier' | 'isStaleBenchmark' | 'decimalCheckPassed'
  >,
): boolean {
  return (
    swap.slippageBps !== null &&
    swap.slippageCostUsd !== null &&
    !swap.isOutlier &&
    !swap.isStaleBenchmark &&
    swap.decimalCheckPassed
  );
}

/**
 * Cross-checks from/to token mints against the pool's base/quote token mints
 * so buy/sell sign never depends blindly on the API's `kind` field.
 */
export function resolveTradeOrientation(
  trade: RawWalletTrade,
  pool: PoolMetadata | undefined,
): ResolvedTradeOrientation {
  const baseMint = pool?.baseTokenAddress ?? null;
  const quoteMint = pool?.quoteTokenAddress ?? null;

  let side: SwapSide = trade.kind;
  let matchedPoolTokens = false;

  if (baseMint && quoteMint) {
    if (trade.toTokenAddress === baseMint && trade.fromTokenAddress === quoteMint) {
      side = 'buy';
      matchedPoolTokens = true;
    } else if (trade.fromTokenAddress === baseMint && trade.toTokenAddress === quoteMint) {
      side = 'sell';
      matchedPoolTokens = true;
    }
  } else if (baseMint) {
    if (trade.toTokenAddress === baseMint) {
      side = 'buy';
      matchedPoolTokens = true;
    } else if (trade.fromTokenAddress === baseMint) {
      side = 'sell';
      matchedPoolTokens = true;
    }
  }

  const baseAddress = side === 'buy' ? trade.toTokenAddress : trade.fromTokenAddress;
  const quoteAddress = side === 'buy' ? trade.fromTokenAddress : trade.toTokenAddress;
  const baseAmount = side === 'buy' ? trade.toTokenAmount : trade.fromTokenAmount;
  const quoteAmount = side === 'buy' ? trade.fromTokenAmount : trade.toTokenAmount;

  const rawQuotePriceUsd = side === 'buy' ? trade.priceFromInUsd : trade.priceToInUsd;
  const quotePriceUsd =
    Number.isFinite(rawQuotePriceUsd) && rawQuotePriceUsd > 0
      ? rawQuotePriceUsd
      : quoteAmount > 0 && trade.volumeInUsd > 0
        ? trade.volumeInUsd / quoteAmount
        : 0;

  const reportedBasePriceUsd = side === 'buy' ? trade.priceToInUsd : trade.priceFromInUsd;

  return {
    side,
    sideCorrected: side !== trade.kind,
    baseAddress,
    quoteAddress,
    baseAmount,
    quoteAmount,
    quotePriceUsd,
    reportedBasePriceUsd,
    matchedPoolTokens,
  };
}

/**
 * Verifies that human-scaled token amounts and USD prices agree with volumeInUsd
 * within a 5% tolerance (catches any raw-lamport / decimal scaling drift).
 */
export function verifyDecimalConsistency(
  quoteAmount: number,
  quotePriceUsd: number,
  fillPriceUsd: number,
  reportedBasePriceUsd: number,
  volumeUsd: number,
): boolean {
  if (
    !Number.isFinite(quoteAmount) ||
    !Number.isFinite(quotePriceUsd) ||
    !Number.isFinite(fillPriceUsd) ||
    quoteAmount <= 0 ||
    quotePriceUsd <= 0 ||
    fillPriceUsd <= 0
  ) {
    return false;
  }

  if (volumeUsd > 0) {
    const impliedVol = quoteAmount * quotePriceUsd;
    const volRatio = Math.abs(impliedVol - volumeUsd) / volumeUsd;
    if (volRatio > 0.05) {
      return false;
    }
  }

  if (Number.isFinite(reportedBasePriceUsd) && reportedBasePriceUsd > 0) {
    const priceRatio = Math.abs(fillPriceUsd - reportedBasePriceUsd) / reportedBasePriceUsd;
    if (priceRatio > 0.05) {
      return false;
    }
  }

  return true;
}

/**
 * Finds the best prior-close or execution-open candle inside a single timeframe array.
 * For prior_interval_close, effective timestamp is candle_start + intervalSec (close time).
 */
export function selectBenchmarkCandle(
  tradeTimestampSec: number,
  candles: OhlcvCandle[] | undefined,
  timeframe: Exclude<BenchmarkTimeframe, null>,
  maxLagSec: number = timeframe === '1s' ? MAX_1S_LAG_SEC : MAX_1M_LAG_SEC,
  options: { allowExecutionOpen?: boolean } = {},
): BenchmarkLookupResult | null {
  if (!candles || candles.length === 0 || !Number.isFinite(tradeTimestampSec)) {
    return null;
  }

  const allowExecutionOpen = options.allowExecutionOpen ?? true;
  const intervalSec = timeframe === '1s' ? 1 : 60;
  const swapBucket = Math.floor(tradeTimestampSec / intervalSec) * intervalSec;

  let bestPrior: OhlcvCandle | null = null;
  let exactBucket: OhlcvCandle | null = null;

  for (const candle of candles) {
    const [ts, open, , , close] = candle;
    if (!Number.isFinite(ts)) continue;

    if (ts < swapBucket) {
      if (Number.isFinite(close) && close > 0) {
        if (!bestPrior || ts > bestPrior[0]) {
          bestPrior = candle;
        }
      }
    } else if (ts === swapBucket) {
      if (Number.isFinite(open) && open > 0) {
        exactBucket = candle;
      }
    }
  }

  if (bestPrior) {
    const effectiveTs = bestPrior[0] + intervalSec;
    const lagSec = Math.max(0, tradeTimestampSec - effectiveTs);
    if (lagSec <= maxLagSec) {
      return {
        priceInQuote: bestPrior[4],
        timestampSec: effectiveTs,
        timeframe,
        source: 'prior_interval_close',
        lagSec,
        isStale: lagSec > MAX_1M_LAG_SEC,
      };
    }
  }

  if (allowExecutionOpen && exactBucket) {
    const effectiveTs = exactBucket[0];
    const lagSec = Math.max(0, tradeTimestampSec - effectiveTs);
    if (lagSec <= maxLagSec) {
      return {
        priceInQuote: exactBucket[1],
        timestampSec: effectiveTs,
        timeframe,
        source: 'execution_interval_open',
        lagSec,
        isStale: lagSec > MAX_1M_LAG_SEC,
      };
    }
  }

  return null;
}

/**
 * Checks whether 1s OHLCV contains a fresh (<= 60s) pre-trade prior_interval_close.
 * Used by the fetcher so a stale 1s candle or a 1s execution_interval_open never
 * blocks falling back to a clean 1m prior_interval_close.
 */
export function hasFreshOneSecondPriorClose(
  tradeTimestampSec: number,
  secCandles: OhlcvCandle[] | undefined,
): boolean {
  const hit = selectBenchmarkCandle(
    tradeTimestampSec,
    secCandles,
    '1s',
    MAX_1S_LAG_SEC,
    { allowExecutionOpen: false },
  );
  return hit !== null && hit.source === 'prior_interval_close';
}

/**
 * Selects the highest-integrity benchmark across 1s and 1m candles:
 * 1. Fresh 1s prior_interval_close (<= 60s)
 * 2. Fresh 1m prior_interval_close (<= 600s)
 * 3. Stale prior_interval_close (600s..3600s, smallest lag) -> flagged STALE_BENCHMARK
 * 4. Execution interval open (1s <= 60s, then 1m <= 600s) only if no prior close exists
 */
export function selectBestBenchmark(
  tradeTimestampSec: number,
  secCandles: OhlcvCandle[] | undefined,
  minCandles: OhlcvCandle[] | undefined,
): BenchmarkLookupResult | null {
  const fresh1sPrior = selectBenchmarkCandle(
    tradeTimestampSec,
    secCandles,
    '1s',
    MAX_1S_LAG_SEC,
    { allowExecutionOpen: false },
  );
  if (fresh1sPrior) return fresh1sPrior;

  const fresh1mPrior = selectBenchmarkCandle(
    tradeTimestampSec,
    minCandles,
    '1m',
    MAX_1M_LAG_SEC,
    { allowExecutionOpen: false },
  );
  if (fresh1mPrior) return fresh1mPrior;

  const stale1sPrior = selectBenchmarkCandle(
    tradeTimestampSec,
    secCandles,
    '1s',
    MAX_STALE_LAG_SEC,
    { allowExecutionOpen: false },
  );
  const stale1mPrior = selectBenchmarkCandle(
    tradeTimestampSec,
    minCandles,
    '1m',
    MAX_STALE_LAG_SEC,
    { allowExecutionOpen: false },
  );
  if (stale1sPrior && stale1mPrior) {
    const pick = stale1sPrior.lagSec <= stale1mPrior.lagSec ? stale1sPrior : stale1mPrior;
    return { ...pick, isStale: pick.lagSec > MAX_1M_LAG_SEC };
  }
  if (stale1sPrior) {
    return { ...stale1sPrior, isStale: stale1sPrior.lagSec > MAX_1M_LAG_SEC };
  }
  if (stale1mPrior) {
    return { ...stale1mPrior, isStale: stale1mPrior.lagSec > MAX_1M_LAG_SEC };
  }

  const open1s = selectBenchmarkCandle(
    tradeTimestampSec,
    secCandles,
    '1s',
    MAX_1S_LAG_SEC,
    { allowExecutionOpen: true },
  );
  if (open1s) return open1s;

  const open1m = selectBenchmarkCandle(
    tradeTimestampSec,
    minCandles,
    '1m',
    MAX_1M_LAG_SEC,
    { allowExecutionOpen: true },
  );
  if (open1m) return open1m;

  return null;
}

/**
 * Computes directional slippage in basis points.
 * Positive bps = adverse slippage (paid more on buy, received less on sell).
 * Negative bps = price improvement.
 */
export function computeSlippageBps(
  side: SwapSide,
  fillPrice: number,
  benchmarkPrice: number,
): number | null {
  if (
    !Number.isFinite(fillPrice) ||
    !Number.isFinite(benchmarkPrice) ||
    fillPrice <= 0 ||
    benchmarkPrice <= 0
  ) {
    return null;
  }

  const rawRatio =
    side === 'buy'
      ? (fillPrice - benchmarkPrice) / benchmarkPrice
      : (benchmarkPrice - fillPrice) / benchmarkPrice;

  const bps = rawRatio * 10_000;
  return Number.isFinite(bps) ? bps : null;
}

/**
 * Computes exact counterfactual USD slippage cost for the traded base quantity:
 * - Buy:  baseAmount * (fillPriceUsd - benchmarkPriceUsd)
 * - Sell: baseAmount * (benchmarkPriceUsd - fillPriceUsd)
 * Positive = execution loss; negative = price improvement.
 */
export function computeCounterfactualCostUsd(
  side: SwapSide,
  baseAmount: number,
  fillPriceUsd: number,
  benchmarkPriceUsd: number | null,
): number | null {
  if (
    benchmarkPriceUsd === null ||
    !Number.isFinite(baseAmount) ||
    !Number.isFinite(fillPriceUsd) ||
    !Number.isFinite(benchmarkPriceUsd) ||
    baseAmount <= 0 ||
    fillPriceUsd <= 0 ||
    benchmarkPriceUsd <= 0
  ) {
    return null;
  }

  const diffPerBase =
    side === 'buy' ? fillPriceUsd - benchmarkPriceUsd : benchmarkPriceUsd - fillPriceUsd;
  const cost = baseAmount * diffPerBase;
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Deduplicates notional volume within a single Solana tx_hash:
 * - Parallel split legs sharing the same (fromToken -> toToken) direction sum together.
 * - Sequential multi-hop legs across different token pairs take max() to avoid double-counting.
 */
export function computeDeduplicatedTxVolumeUsd(legs: RawWalletTrade[]): number {
  if (legs.length === 0) return 0;
  if (legs.length === 1) return legs[0].volumeInUsd;

  const byDirection = new Map<string, number>();
  for (const leg of legs) {
    const key = `${leg.fromTokenAddress}->${leg.toTokenAddress}`;
    byDirection.set(key, (byDirection.get(key) ?? 0) + leg.volumeInUsd);
  }

  let maxStepVolume = 0;
  for (const sum of byDirection.values()) {
    if (sum > maxStepVolume) maxStepVolume = sum;
  }
  return maxStepVolume;
}

/**
 * Assigns a transparent A-F execution grade from per-leg VWAP and high-risk fill rates,
 * paired with one data-derived diagnostic sentence.
 */
export function computeExecutionGrade(
  swaps: AuditedSwap[],
  metrics: {
    nonDustEligibleCount: number;
    highRiskFillCount: number;
    severeSlippageCount: number;
    volumeWeightedAvgSlippageBps: number | null;
    totalAdverseSlippageCostUsd: number;
    worstSwapCostUsd: number | null;
  },
): ExecutionGrade {
  const {
    nonDustEligibleCount,
    highRiskFillCount,
    severeSlippageCount,
    volumeWeightedAvgSlippageBps,
    totalAdverseSlippageCostUsd,
    worstSwapCostUsd,
  } = metrics;

  if (nonDustEligibleCount === 0 || volumeWeightedAvgSlippageBps === null) {
    return {
      letter: 'N/A',
      label: 'Insufficient Data',
      insight: 'No eligible non-dust swaps with fresh benchmarks to grade.',
      lowLiquidityLossSharePct: null,
      multiHopLossSharePct: null,
    };
  }

  const anchorBps = Math.max(0, volumeWeightedAvgSlippageBps);
  const highRiskRatio = highRiskFillCount / nonDustEligibleCount;
  const severeRatio = severeSlippageCount / nonDustEligibleCount;

  let letter: ExecutionGradeLetter;
  let label: string;
  if (anchorBps <= 25 && highRiskRatio === 0) {
    letter = 'A';
    label = 'Tight Execution';
  } else if (anchorBps <= 75 && highRiskRatio <= 0.1 && severeRatio === 0) {
    letter = 'B';
    label = 'Controlled Drag';
  } else if (anchorBps <= 150 && highRiskRatio <= 0.25) {
    letter = 'C';
    label = 'Moderate Drag';
  } else if (anchorBps <= 400 && highRiskRatio <= 0.5 && severeRatio < 0.25) {
    letter = 'D';
    label = 'Heavy Slippage';
  } else {
    letter = 'F';
    label = 'Severe Execution Drag';
  }

  const eligibleAdverse = swaps.filter(
    (s) => isSwapEligibleForStats(s) && (s.slippageCostUsd ?? 0) > 0,
  );
  const lowLiqLoss = eligibleAdverse
    .filter((s) => s.riskFlags.includes('LOW_LIQUIDITY_POOL'))
    .reduce((acc, s) => acc + (s.slippageCostUsd ?? 0), 0);
  const multiHopLoss = eligibleAdverse
    .filter((s) => s.riskFlags.includes('MULTI_HOP_LEG'))
    .reduce((acc, s) => acc + (s.slippageCostUsd ?? 0), 0);

  const lowLiquidityLossSharePct =
    totalAdverseSlippageCostUsd > 0
      ? (lowLiqLoss / totalAdverseSlippageCostUsd) * 100
      : null;
  const multiHopLossSharePct =
    totalAdverseSlippageCostUsd > 0
      ? (multiHopLoss / totalAdverseSlippageCostUsd) * 100
      : null;

  let insight: string;
  if (letter === 'A') {
    insight = `Tight fills across ${nonDustEligibleCount} non-dust swaps (${volumeWeightedAvgSlippageBps.toFixed(1)} bps per-leg VWAP, 0 fills above 200 bps).`;
  } else if (lowLiquidityLossSharePct !== null && lowLiquidityLossSharePct >= 50) {
    insight = `${highRiskFillCount} of ${nonDustEligibleCount} non-dust fills crossed 200 bps; low-liquidity pools (<$50K) drove ${Math.round(lowLiquidityLossSharePct)}% ($${lowLiqLoss.toFixed(2)}) of adverse slippage.`;
  } else if (multiHopLossSharePct !== null && multiHopLossSharePct >= 50) {
    insight = `${highRiskFillCount} of ${nonDustEligibleCount} non-dust fills crossed 200 bps; multi-hop legs accounted for ${Math.round(multiHopLossSharePct)}% ($${multiHopLoss.toFixed(2)}) of adverse slippage.`;
  } else {
    const worstText =
      worstSwapCostUsd !== null ? `, worst single loss $${worstSwapCostUsd.toFixed(2)}` : '';
    insight = `${highRiskFillCount} of ${nonDustEligibleCount} non-dust fills crossed 200 bps (${volumeWeightedAvgSlippageBps.toFixed(1)} bps per-leg VWAP${worstText}).`;
  }

  return {
    letter,
    label,
    insight,
    lowLiquidityLossSharePct,
    multiHopLossSharePct,
  };
}

/**
 * Constant-product (x*y=k) AMM pre-trade order split estimator.
 * Assumes one-sided depth = 0.5 * poolReserveUsd and arbitrage refill between clips.
 */
export function estimateAmmSplitPlan(
  poolReserveUsd: number,
  plannedOrderUsd: number,
  targetMaxImpactBps: number,
): AmmSplitEstimate | null {
  if (
    !Number.isFinite(poolReserveUsd) ||
    !Number.isFinite(plannedOrderUsd) ||
    !Number.isFinite(targetMaxImpactBps) ||
    poolReserveUsd <= 0 ||
    plannedOrderUsd <= 0 ||
    targetMaxImpactBps <= 0 ||
    targetMaxImpactBps >= 9500
  ) {
    return null;
  }

  const halfReserve = poolReserveUsd * 0.5;
  const singleImpactRatio = plannedOrderUsd / (halfReserve + plannedOrderUsd);
  const singleSwapImpactBps = singleImpactRatio * 10_000;
  const singleSwapEstCostUsd = plannedOrderUsd * singleImpactRatio;

  const targetRatio = targetMaxImpactBps / 10_000;
  const maxClipUsd = halfReserve * (targetRatio / (1 - targetRatio));
  const recommendedClips = Math.max(1, Math.ceil(plannedOrderUsd / maxClipUsd));
  const clipSizeUsd = plannedOrderUsd / recommendedClips;
  const perClipImpactBps = (clipSizeUsd / (halfReserve + clipSizeUsd)) * 10_000;
  const estimatedSavedBps = Math.max(0, singleSwapImpactBps - perClipImpactBps);

  return {
    poolReserveUsd,
    plannedOrderUsd,
    targetMaxImpactBps,
    singleSwapImpactBps,
    singleSwapEstCostUsd,
    maxClipUsd,
    recommendedClips,
    clipSizeUsd,
    perClipImpactBps,
    estimatedSavedBps,
    tooThinWarning: recommendedClips > 20 || maxClipUsd < 25,
  };
}

/**
 * Compares the executed pool against current Solana pools indexed by CoinGecko for the same base token.
 */
export function compareCrossPoolLiquidity(
  tokenAddress: string,
  currentPoolAddress: string | null,
  currentReserveUsd: number | null,
  pools: AlternativePoolInfo[],
): CrossPoolComparison {
  const sorted = [...pools]
    .filter((p) => Number.isFinite(p.reserveInUsd) && p.reserveInUsd >= 0)
    .sort((a, b) => b.reserveInUsd - a.reserveInUsd);

  const alternatives = currentPoolAddress
    ? sorted.filter((p) => p.address !== currentPoolAddress)
    : sorted;

  const bestAlternative = alternatives[0] ?? null;
  const matchedCurrent = currentPoolAddress
    ? sorted.find((p) => p.address === currentPoolAddress)
    : undefined;
  const effectiveCurrentReserve = currentReserveUsd ?? matchedCurrent?.reserveInUsd ?? null;

  if (!bestAlternative) {
    return {
      tokenAddress,
      currentPoolAddress,
      currentReserveUsd: effectiveCurrentReserve,
      verdict: 'no_alternatives',
      bestAlternative: null,
      depthMultiple: null,
      pools: sorted.slice(0, 5),
      summary:
        'Only one Solana pool is currently indexed for this token. Slippage reflects single-pool depth.',
    };
  }

  const baseReserve = effectiveCurrentReserve ?? 0;
  const depthMultiple = baseReserve > 0 ? bestAlternative.reserveInUsd / baseReserve : null;

  if (
    bestAlternative.reserveInUsd >= 1_000 &&
    (baseReserve <= 0 || bestAlternative.reserveInUsd >= baseReserve * 1.25)
  ) {
    const multText =
      depthMultiple !== null ? ` (${depthMultiple.toFixed(1)}x deeper)` : '';
    return {
      tokenAddress,
      currentPoolAddress,
      currentReserveUsd: effectiveCurrentReserve,
      verdict: 'deeper_pool_available',
      bestAlternative,
      depthMultiple,
      pools: sorted.slice(0, 5),
      summary: `Deeper pool currently indexed on ${bestAlternative.dex}: ${bestAlternative.name} with $${bestAlternative.reserveInUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} reserve${multText}.`,
    };
  }

  return {
    tokenAddress,
    currentPoolAddress,
    currentReserveUsd: effectiveCurrentReserve,
    verdict: 'already_deepest',
    bestAlternative,
    depthMultiple,
    pools: sorted.slice(0, 5),
    summary:
      'Executed in the deepest currently indexed Solana pool for this token; reducing order size is the main way to cut impact.',
  };
}

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function shortMint(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

export interface AuditInputContext {
  poolsByAddress: Map<string, PoolMetadata>;
  tokensByAddress: Map<string, TokenMetadata>;
  /** 1s candles per pool (currency=token, token=base) */
  secondCandlesByPool: Map<string, OhlcvCandle[]>;
  /** 1m candles per pool (currency=token, token=base) */
  minuteCandlesByPool: Map<string, OhlcvCandle[]>;
}

export function auditWalletSwaps(
  rawTrades: RawWalletTrade[],
  ctx: AuditInputContext,
): { swaps: AuditedSwap[]; summary: AuditSummary } {
  const txGroups = new Map<string, RawWalletTrade[]>();
  for (const t of rawTrades) {
    const arr = txGroups.get(t.txHash) ?? [];
    arr.push(t);
    txGroups.set(t.txHash, arr);
  }

  const txLegCursor = new Map<string, number>();

  const preliminary: AuditedSwap[] = rawTrades.map((trade) => {
    const pool = ctx.poolsByAddress.get(trade.poolAddress);
    const orientation = resolveTradeOrientation(trade, pool);
    const timestampSec = Math.floor(new Date(trade.blockTimestamp).getTime() / 1000);

    const baseMeta = ctx.tokensByAddress.get(orientation.baseAddress);
    const quoteMeta = ctx.tokensByAddress.get(orientation.quoteAddress);

    const fillPriceInQuote =
      orientation.baseAmount > 0 && orientation.quoteAmount > 0
        ? orientation.quoteAmount / orientation.baseAmount
        : 0;
    const fillPriceUsd = fillPriceInQuote * orientation.quotePriceUsd;

    const decimalCheckPassed = verifyDecimalConsistency(
      orientation.quoteAmount,
      orientation.quotePriceUsd,
      fillPriceUsd,
      orientation.reportedBasePriceUsd,
      trade.volumeInUsd,
    );

    const benchmark =
      orientation.matchedPoolTokens && fillPriceInQuote > 0
        ? selectBestBenchmark(
            timestampSec,
            ctx.secondCandlesByPool.get(trade.poolAddress),
            ctx.minuteCandlesByPool.get(trade.poolAddress),
          )
        : null;

    const benchmarkPriceInQuote = benchmark ? benchmark.priceInQuote : null;
    const benchmarkPriceUsd =
      benchmark && orientation.quotePriceUsd > 0
        ? benchmark.priceInQuote * orientation.quotePriceUsd
        : null;

    const slippageBps =
      benchmarkPriceInQuote !== null
        ? computeSlippageBps(orientation.side, fillPriceInQuote, benchmarkPriceInQuote)
        : null;
    const slippagePct = slippageBps !== null ? slippageBps / 100 : null;
    const slippageCostUsd = decimalCheckPassed
      ? computeCounterfactualCostUsd(
          orientation.side,
          orientation.baseAmount,
          fillPriceUsd,
          benchmarkPriceUsd,
        )
      : null;

    const txLegs = txGroups.get(trade.txHash) ?? [trade];
    const txLegCount = txLegs.length;
    const nextIdx = (txLegCursor.get(trade.txHash) ?? 0) + 1;
    txLegCursor.set(trade.txHash, nextIdx);

    const isDust = trade.volumeInUsd < DUST_THRESHOLD_USD;
    const isStaleBenchmark = benchmark?.isStale ?? false;
    const isOutlier =
      trade.isAnomalous ||
      (slippageBps !== null && Math.abs(slippageBps) > OUTLIER_SLIPPAGE_BPS);

    const riskFlags: RiskFlag[] = [];
    if (!decimalCheckPassed) {
      riskFlags.push('DECIMAL_MISMATCH');
    }

    if (benchmark === null || slippageBps === null) {
      riskFlags.push('INSUFFICIENT_BENCHMARK_DATA');
    } else if (isStaleBenchmark) {
      riskFlags.push('STALE_BENCHMARK');
    } else if (decimalCheckPassed && !isOutlier) {
      if (slippageBps > SEVERE_SLIPPAGE_BPS) {
        riskFlags.push('SEVERE_SLIPPAGE');
      } else if (slippageBps > HIGH_SLIPPAGE_BPS) {
        riskFlags.push('HIGH_SLIPPAGE');
      }
    }

    const poolReserveUsd = pool?.reserveInUsd ?? null;
    if (
      poolReserveUsd !== null &&
      poolReserveUsd > 0 &&
      poolReserveUsd < LOW_LIQUIDITY_THRESHOLD_USD
    ) {
      riskFlags.push('LOW_LIQUIDITY_POOL');
    }

    if (txLegCount > 1) {
      riskFlags.push('MULTI_HOP_LEG');
    }
    if (isDust) {
      riskFlags.push('DUST_TRADE');
    }
    if (slippageBps !== null && Math.abs(slippageBps) > OUTLIER_SLIPPAGE_BPS) {
      riskFlags.push('OUTLIER_SLIPPAGE');
    }
    if (trade.isAnomalous) {
      riskFlags.push('ANOMALOUS_TRADE');
    }

    const poolFeePercentage = pool?.poolFeePercentage ?? null;
    const poolFeeBps =
      poolFeePercentage !== null && Number.isFinite(poolFeePercentage)
        ? poolFeePercentage * 100
        : null;
    const estimatedFeeDragUsd =
      poolFeePercentage !== null && Number.isFinite(poolFeePercentage)
        ? trade.volumeInUsd * (poolFeePercentage / 100)
        : null;
    const feeNote =
      poolFeePercentage !== null
        ? `Pool fee ${poolFeePercentage}% (${poolFeeBps?.toFixed(1)} bps) reported by CoinGecko; embedded in AMM fill price.`
        : 'Pool fee tier not reported by CoinGecko for this pool; AMM fee is embedded in the fill price.';

    const baseSymbol = baseMeta?.symbol || pool?.baseSymbol || shortMint(orientation.baseAddress);
    const quoteSymbol = quoteMeta?.symbol || pool?.quoteSymbol || shortMint(orientation.quoteAddress);
    const poolName = pool?.name || `${baseSymbol} / ${quoteSymbol}`;

    const methodologyNote = !decimalCheckPassed
      ? 'Excluded from aggregates: token amount * quote USD price diverged >5% from reported USD volume.'
      : benchmark
        ? `Fill ratio (${baseSymbol}/${quoteSymbol}) vs ${benchmark.timeframe} ${
            benchmark.source === 'prior_interval_close'
              ? 'prior candle close'
              : 'execution candle open'
          } at ${new Date(benchmark.timestampSec * 1000).toISOString()} (${benchmark.lagSec}s before fill)${
            isStaleBenchmark
              ? '. Flagged STALE_BENCHMARK (>10m lag) and excluded from headline KPIs.'
              : '.'
          }`
        : 'No pre-trade OHLCV benchmark within 60 minutes of execution.';

    return {
      id: trade.id,
      txHash: trade.txHash,
      solscanUrl: `https://solscan.io/tx/${trade.txHash}`,
      blockNumber: trade.blockNumber,
      timestampIso: trade.blockTimestamp,
      timestampSec,
      poolAddress: trade.poolAddress,
      poolName,
      dex: pool?.dex || trade.poolDex,
      poolReserveUsd,
      poolFeePercentage,
      side: orientation.side,
      reportedKind: trade.kind,
      sideCorrected: orientation.sideCorrected,
      baseToken: {
        address: orientation.baseAddress,
        symbol: baseSymbol,
        name: baseMeta?.name || baseSymbol,
        decimals: baseMeta?.decimals ?? null,
        amount: orientation.baseAmount,
        imageUrl: baseMeta?.imageUrl ?? null,
      },
      quoteToken: {
        address: orientation.quoteAddress,
        symbol: quoteSymbol,
        name: quoteMeta?.name || quoteSymbol,
        decimals: quoteMeta?.decimals ?? null,
        amount: orientation.quoteAmount,
        imageUrl: quoteMeta?.imageUrl ?? null,
      },
      volumeUsd: trade.volumeInUsd,
      fillPriceInQuote,
      fillPriceUsd,
      benchmarkPriceInQuote,
      benchmarkPriceUsd,
      benchmarkTimestampSec: benchmark?.timestampSec ?? null,
      benchmarkTimestampIso: benchmark
        ? new Date(benchmark.timestampSec * 1000).toISOString()
        : null,
      benchmarkTimeframe: benchmark?.timeframe ?? null,
      benchmarkSource: benchmark?.source ?? 'unavailable',
      benchmarkLagSec: benchmark?.lagSec ?? null,
      isStaleBenchmark,
      slippageBps,
      slippagePct,
      slippageCostUsd,
      cumulativeSlippageCostUsd: 0,
      poolFeeBps,
      estimatedFeeDragUsd,
      feeNote,
      txLegCount,
      txLegIndex: nextIdx,
      isDust,
      isOutlier,
      isAnomalous: trade.isAnomalous,
      decimalCheckPassed,
      riskFlags,
      methodologyNote,
    };
  });

  // Compute cumulative slippage cost in deterministic chronological order
  const chronological = [...preliminary].sort(compareSwapsChronological);

  let runningCost = 0;
  const cumulativeById = new Map<string, number>();
  for (const swap of chronological) {
    if (isSwapEligibleForStats(swap)) {
      runningCost += swap.slippageCostUsd ?? 0;
    }
    cumulativeById.set(swap.id, runningCost);
  }

  // Table displays newest-first (exact reverse of chronological order)
  const swaps = preliminary
    .map((s) => ({
      ...s,
      cumulativeSlippageCostUsd: cumulativeById.get(s.id) ?? 0,
    }))
    .sort((a, b) => compareSwapsChronological(b, a));

  let multiHopTransactions = 0;
  let totalAuditedVolumeUsd = 0;
  for (const legs of txGroups.values()) {
    if (legs.length > 1) multiHopTransactions += 1;
    totalAuditedVolumeUsd += computeDeduplicatedTxVolumeUsd(legs);
  }

  const rawLegVolumeUsd = swaps.reduce((acc, s) => acc + s.volumeUsd, 0);
  const benchmarked = swaps.filter((s) => s.slippageBps !== null);
  const eligibleForStats = swaps.filter(isSwapEligibleForStats);
  const nonDustEligible = eligibleForStats.filter((s) => !s.isDust);

  const medianPool = nonDustEligible.length > 0 ? nonDustEligible : eligibleForStats;
  const medianSlippageBps = computeMedian(
    medianPool.map((s) => s.slippageBps as number),
  );

  const vwapDenom = eligibleForStats.reduce((acc, s) => acc + s.volumeUsd, 0);
  const vwapNum = eligibleForStats.reduce(
    (acc, s) => acc + s.volumeUsd * (s.slippageBps as number),
    0,
  );
  const volumeWeightedAvgSlippageBps = vwapDenom > 0 ? vwapNum / vwapDenom : null;

  const simpleMeanSlippageBps =
    medianPool.length > 0
      ? medianPool.reduce((acc, s) => acc + (s.slippageBps as number), 0) /
        medianPool.length
      : null;

  const totalHiddenSlippageCostUsd = eligibleForStats.reduce(
    (acc, s) => acc + (s.slippageCostUsd ?? 0),
    0,
  );

  const totalAdverseSlippageCostUsd = eligibleForStats.reduce(
    (acc, s) => acc + Math.max(0, s.slippageCostUsd ?? 0),
    0,
  );

  const eligibleTxHashes = new Set(eligibleForStats.map((s) => s.txHash));
  let eligibleDedupedVolumeUsd = 0;
  for (const [txHash, legs] of txGroups.entries()) {
    if (eligibleTxHashes.has(txHash)) {
      eligibleDedupedVolumeUsd += computeDeduplicatedTxVolumeUsd(legs);
    }
  }

  const effectiveDragBps =
    eligibleDedupedVolumeUsd > 0 && eligibleForStats.length > 0
      ? (totalHiddenSlippageCostUsd / eligibleDedupedVolumeUsd) * 10_000
      : null;

  const totalKnownPoolFeeUsd = swaps.reduce(
    (acc, s) => acc + (s.estimatedFeeDragUsd ?? 0),
    0,
  );

  const poolsWithFeeMetadata = new Set(
    swaps.filter((s) => s.poolFeePercentage !== null).map((s) => s.poolAddress),
  ).size;

  // Worst single swap excludes dust, outliers, stale benchmarks, and decimal mismatches
  const worstCandidate = nonDustEligible
    .filter((s) => (s.slippageCostUsd ?? 0) > 0)
    .sort((a, b) => (b.slippageCostUsd ?? 0) - (a.slippageCostUsd ?? 0))[0];

  const worstSwap = worstCandidate
    ? {
        id: worstCandidate.id,
        txHash: worstCandidate.txHash,
        solscanUrl: worstCandidate.solscanUrl,
        poolName: worstCandidate.poolName,
        side: worstCandidate.side,
        volumeUsd: worstCandidate.volumeUsd,
        slippageBps: worstCandidate.slippageBps as number,
        slippageCostUsd: worstCandidate.slippageCostUsd as number,
        timestampIso: worstCandidate.timestampIso,
      }
    : null;

  const highRiskFillCount = nonDustEligible.filter(
    (s) =>
      s.riskFlags.includes('HIGH_SLIPPAGE') ||
      s.riskFlags.includes('SEVERE_SLIPPAGE'),
  ).length;
  const severeSlippageCount = nonDustEligible.filter((s) =>
    s.riskFlags.includes('SEVERE_SLIPPAGE'),
  ).length;

  const executionGrade = computeExecutionGrade(swaps, {
    nonDustEligibleCount: nonDustEligible.length,
    highRiskFillCount,
    severeSlippageCount,
    volumeWeightedAvgSlippageBps,
    totalAdverseSlippageCostUsd,
    worstSwapCostUsd: worstSwap?.slippageCostUsd ?? null,
  });

  const summary: AuditSummary = {
    totalSwapsAudited: swaps.length,
    uniqueTransactions: txGroups.size,
    multiHopTransactions,
    benchmarkedSwaps: benchmarked.length,
    nonDustEligibleCount: nonDustEligible.length,
    missingBenchmarkCount: swaps.length - benchmarked.length,
    staleBenchmarkCount: swaps.filter((s) => s.isStaleBenchmark).length,
    decimalMismatchCount: swaps.filter((s) => !s.decimalCheckPassed).length,
    dustTradeCount: swaps.filter((s) => s.isDust).length,
    outlierCount: swaps.filter((s) => s.isOutlier).length,
    totalAuditedVolumeUsd,
    rawLegVolumeUsd,
    totalHiddenSlippageCostUsd,
    totalAdverseSlippageCostUsd,
    medianSlippageBps,
    volumeWeightedAvgSlippageBps,
    effectiveDragBps,
    simpleMeanSlippageBps,
    totalKnownPoolFeeUsd,
    poolsWithFeeMetadata,
    worstSwap,
    highRiskFillCount,
    severeSlippageCount,
    lowLiquidityFillCount: swaps.filter((s) =>
      s.riskFlags.includes('LOW_LIQUIDITY_POOL'),
    ).length,
    secondLevelBenchmarkCount: swaps.filter((s) => s.benchmarkTimeframe === '1s')
      .length,
    minuteLevelBenchmarkCount: swaps.filter((s) => s.benchmarkTimeframe === '1m')
      .length,
    executionGrade,
  };

  return { swaps, summary };
}

export function buildAuditMethodology(): AuditMethodology {
  return {
    benchmarkRule:
      'Compares each fill ratio (quote/base) against the prior completed OHLCV candle close (1s <= 60s lag preferred, 1m <= 600s fallback, empty intervals filled). Benchmarks with 10m-60m lag are marked STALE_BENCHMARK and excluded from headline totals.',
    costFormulaRule:
      'Counterfactual USD slippage cost equals base_amount * (fill_usd - benchmark_usd) on buys and base_amount * (benchmark_usd - fill_usd) on sells.',
    volumeDeduplicationRule:
      'Same-tx parallel split legs (same token pair) sum together; sequential multi-hop legs take max(step volume) per tx_hash to avoid double-counting notional.',
    dustThresholdUsd: DUST_THRESHOLD_USD,
    outlierThresholdBps: OUTLIER_SLIPPAGE_BPS,
    lowLiquidityThresholdUsd: LOW_LIQUIDITY_THRESHOLD_USD,
    disclaimer:
      'Slippage bps, counterfactual cost estimates, and risk flags are computed by SlippageLens from CoinGecko API data and are not native CoinGecko fields.',
  };
}
