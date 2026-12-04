import { describe, expect, it } from 'vitest';
import {
  auditWalletSwaps,
  compareCrossPoolLiquidity,
  compareSwapsChronological,
  computeCounterfactualCostUsd,
  computeDeduplicatedTxVolumeUsd,
  computeExecutionGrade,
  computeMedian,
  computeSlippageBps,
  estimateAmmSplitPlan,
  hasFreshOneSecondPriorClose,
  isSwapEligibleForStats,
  resolveTradeOrientation,
  selectBenchmarkCandle,
  selectBestBenchmark,
  verifyDecimalConsistency,
} from '../execution-math';
import { clusterTimestamps } from '../coingecko';
import type { OhlcvCandle, PoolMetadata, RawWalletTrade, TokenMetadata } from '../types';

const BASE_MINT = 'BB843oCDKgqZyQXiGfF5RAHF1ZYsEBQx8oxGq5dPZqHq';
const QUOTE_MINT = 'So11111111111111111111111111111111111111112';
const ALT_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const POOL_ADDR = 'JDr2NLW1FArFFxUGpz39xiz7mfWiVqZd8zgxWD4gHEry';

function makePool(overrides: Partial<PoolMetadata> = {}): PoolMetadata {
  return {
    address: POOL_ADDR,
    name: 'BB84 / SOL',
    dex: 'raydium',
    reserveInUsd: 38_775.7,
    poolFeePercentage: null,
    baseTokenAddress: BASE_MINT,
    quoteTokenAddress: QUOTE_MINT,
    baseSymbol: 'BB84',
    quoteSymbol: 'SOL',
    ...overrides,
  };
}

function makeTrade(overrides: Partial<RawWalletTrade> = {}): RawWalletTrade {
  return {
    id: 'solana_1',
    poolAddress: POOL_ADDR,
    poolDex: 'raydium',
    blockNumber: 477333256,
    blockTimestamp: '2026-12-04T10:03:25Z', // ts = 1796378605
    txHash: 'tx_single_1',
    txFromAddress: 'Wallet11111111111111111111111111111111111111',
    kind: 'sell',
    fromTokenAddress: BASE_MINT,
    toTokenAddress: QUOTE_MINT,
    fromTokenAmount: 2_200_000,
    toTokenAmount: 6.588314746,
    priceFromInUsd: 0.000199440227,
    priceToInUsd: 66.597987,
    priceFromInCurrencyToken: 0.00000299468852,
    priceToInCurrencyToken: 1.0,
    volumeInUsd: 438.7685,
    isAnomalous: false,
    ...overrides,
  };
}

const DEFAULT_TOKENS = new Map<string, TokenMetadata>([
  [
    BASE_MINT,
    { address: BASE_MINT, symbol: 'BB84', name: 'BB84', decimals: 6, imageUrl: null, priceUsd: 0.0002 },
  ],
  [
    QUOTE_MINT,
    { address: QUOTE_MINT, symbol: 'SOL', name: 'Wrapped SOL', decimals: 9, imageUrl: null, priceUsd: 66.6 },
  ],
]);

describe('computeSlippageBps & computeCounterfactualCostUsd', () => {
  it('computes directional slippage bps for buys and sells', () => {
    expect(computeSlippageBps('buy', 102, 100)).toBeCloseTo(200, 6);
    expect(computeSlippageBps('buy', 99.5, 100)).toBeCloseTo(-50, 6);
    expect(computeSlippageBps('sell', 95, 100)).toBeCloseTo(500, 6);
    expect(computeSlippageBps('sell', 101, 100)).toBeCloseTo(-100, 6);
    expect(computeSlippageBps('buy', 0, 100)).toBeNull();
    expect(computeSlippageBps('sell', Number.NaN, 100)).toBeNull();
  });

  it('computes exact counterfactual USD cost on large (+4500 bps) buy and sell fills without linear distortion', () => {
    // Buy: paid $1,000 for 689.655172 tokens at $1.45 vs benchmark $1.00 (+4500 bps)
    // Counterfactual overpay = 689.655172 * ($1.45 - $1.00) = $310.34 (NOT linear $450.00)
    const buyCost = computeCounterfactualCostUsd('buy', 1000 / 1.45, 1.45, 1.0);
    expect(buyCost).toBeCloseTo(310.3448, 2);

    // Sell: sold 1,000 tokens at $0.55 ($550 received) vs benchmark $1.00 (+4500 bps)
    // Counterfactual proceeds lost = 1000 * ($1.00 - $0.55) = $450.00 (NOT linear $247.50)
    const sellCost = computeCounterfactualCostUsd('sell', 1000, 0.55, 1.0);
    expect(sellCost).toBeCloseTo(450.0, 2);

    // Price improvement yields negative cost
    expect(computeCounterfactualCostUsd('buy', 100, 0.98, 1.0)).toBeCloseTo(-2.0, 6);
  });
});

describe('resolveTradeOrientation & verifyDecimalConsistency', () => {
  it('corrects side when API kind conflicts with pool base/quote mints', () => {
    const mislabeled = makeTrade({
      kind: 'sell',
      fromTokenAddress: QUOTE_MINT,
      toTokenAddress: BASE_MINT,
      fromTokenAmount: 10,
      toTokenAmount: 1_000_000,
    });
    const res = resolveTradeOrientation(mislabeled, makePool());
    expect(res.side).toBe('buy');
    expect(res.sideCorrected).toBe(true);
    expect(res.matchedPoolTokens).toBe(true);
  });

  it('passes properly scaled Solana amounts and flags 10^6 / 100x scaling errors', () => {
    expect(
      verifyDecimalConsistency(6.588314746, 66.597987, 0.0001994402, 0.0001994402, 438.7685),
    ).toBe(true);
    expect(
      verifyDecimalConsistency(6_588_314_746, 66.597987, 0.0001994402, 0.0001994402, 438.7685),
    ).toBe(false);
  });
});

describe('OHLCV benchmark selection & anti-staleness guards', () => {
  const tradeTs = 1796378605;

  it('prefers immediate prior interval close and measures lag from candle close time', () => {
    // 1m candle at 1796378520 covers [1796378520, 1796378580), so close time is 1796378580 (25s before 1796378605)
    const minCandles: OhlcvCandle[] = [
      [1796378520, 0.0000031, 0.0000031, 0.0000031, 0.0000031443, 10],
    ];
    const hit = selectBenchmarkCandle(tradeTs, minCandles, '1m');
    expect(hit).not.toBeNull();
    expect(hit?.source).toBe('prior_interval_close');
    expect(hit?.timestampSec).toBe(1796378580);
    expect(hit?.lagSec).toBe(25);
    expect(hit?.isStale).toBe(false);
  });

  it('prevents an 8-hour stale 1s candle from blocking a fresh 1m benchmark', () => {
    const staleSec: OhlcvCandle[] = [[tradeTs - 28_800, 1, 1, 1, 0.000001, 5]];
    const freshMin: OhlcvCandle[] = [[1796378520, 0.000003, 0.000003, 0.000003, 0.0000031, 50]];

    expect(hasFreshOneSecondPriorClose(tradeTs, staleSec)).toBe(false);
    const best = selectBestBenchmark(tradeTs, staleSec, freshMin);
    expect(best?.timeframe).toBe('1m');
    expect(best?.source).toBe('prior_interval_close');
    expect(best?.priceInQuote).toBeCloseTo(0.0000031, 10);
    expect(best?.isStale).toBe(false);
  });

  it('prevents a self-contaminated 1s execution_interval_open from blocking a clean 1m prior_interval_close', () => {
    const openOnlySec: OhlcvCandle[] = [[tradeTs, 0.00000299, 0.00000299, 0.00000299, 0.00000299, 6.5]];
    const cleanMin: OhlcvCandle[] = [[1796378520, 0.00000314, 0.00000314, 0.00000314, 0.0000031443, 20]];

    expect(hasFreshOneSecondPriorClose(tradeTs, openOnlySec)).toBe(false);
    const best = selectBestBenchmark(tradeTs, openOnlySec, cleanMin);
    expect(best?.timeframe).toBe('1m');
    expect(best?.source).toBe('prior_interval_close');
    expect(best?.priceInQuote).toBeCloseTo(0.0000031443, 10);
  });

  it('marks 15-minute lagged prior_close as STALE_BENCHMARK, rejects >60m, and keeps 61s..600s 1s candles non-stale when 1m is missing', () => {
    const lag119sSec: OhlcvCandle[] = [[tradeTs - 120, 0.000003, 0.000003, 0.000003, 0.000003, 1]];
    const hit119s = selectBestBenchmark(tradeTs, lag119sSec, undefined);
    expect(hit119s).not.toBeNull();
    expect(hit119s?.lagSec).toBe(119);
    expect(hit119s?.isStale).toBe(false);

    const lag15m: OhlcvCandle[] = [[tradeTs - 960, 0.000003, 0.000003, 0.000003, 0.000003, 1]];
    const hit = selectBestBenchmark(tradeTs, undefined, lag15m);
    expect(hit).not.toBeNull();
    expect(hit?.isStale).toBe(true);

    const lag2h: OhlcvCandle[] = [[tradeTs - 7200, 0.000003, 0.000003, 0.000003, 0.000003, 1]];
    expect(selectBestBenchmark(tradeTs, undefined, lag2h)).toBeNull();
  });
});

describe('multi-hop & parallel split volume deduplication', () => {
  it('sums parallel split legs (same from->to) while deduplicating sequential multi-hop legs', () => {
    const parallelA = makeTrade({
      id: 'p1',
      txHash: 'split_tx',
      fromTokenAddress: BASE_MINT,
      toTokenAddress: QUOTE_MINT,
      volumeInUsd: 500,
    });
    const parallelB = makeTrade({
      id: 'p2',
      txHash: 'split_tx',
      poolAddress: 'PoolOrca11111111111111111111111111111111111',
      fromTokenAddress: BASE_MINT,
      toTokenAddress: QUOTE_MINT,
      volumeInUsd: 500,
    });
    expect(computeDeduplicatedTxVolumeUsd([parallelA, parallelB])).toBeCloseTo(1000, 4);

    // Sequential hop: BASE -> QUOTE ($438) then QUOTE -> ALT ($433)
    const hop1 = makeTrade({
      id: 'h1',
      txHash: 'seq_tx',
      fromTokenAddress: BASE_MINT,
      toTokenAddress: QUOTE_MINT,
      volumeInUsd: 438,
    });
    const hop2 = makeTrade({
      id: 'h2',
      txHash: 'seq_tx',
      fromTokenAddress: QUOTE_MINT,
      toTokenAddress: ALT_MINT,
      volumeInUsd: 433,
    });
    expect(computeDeduplicatedTxVolumeUsd([hop1, hop2])).toBeCloseTo(438, 4);
  });
});

describe('auditWalletSwaps end-to-end math & guards', () => {
  it('computes exact counterfactual Raydium sell loss ($21.92 at +475.84 bps) and flags HIGH_SLIPPAGE + LOW_LIQUIDITY_POOL', () => {
    const trade = makeTrade();
    const pools = new Map([[POOL_ADDR, makePool()]]);
    const secCandles = new Map<string, OhlcvCandle[]>([
      [
        POOL_ADDR,
        [
          [1796378605, 0.0000031443071466, 0.0000031443071466, 0.0000029946885209, 0.0000029946885209, 6.5883],
          [1796378604, 0.0000031443071466, 0.0000031443071466, 0.0000031443071466, 0.0000031443071466, 0],
        ],
      ],
    ]);

    const { swaps, summary } = auditWalletSwaps([trade], {
      poolsByAddress: pools,
      tokensByAddress: DEFAULT_TOKENS,
      secondCandlesByPool: secCandles,
      minuteCandlesByPool: new Map(),
    });

    expect(swaps[0].slippageBps).toBeCloseTo(475.84, 1);
    // Exact counterfactual proceeds lost: 2.2M * (0.0002094045 - 0.0001994402) = $21.92 (vs linear $20.88)
    expect(swaps[0].slippageCostUsd).toBeCloseTo(21.92, 1);
    expect(swaps[0].benchmarkTimeframe).toBe('1s');
    expect(swaps[0].benchmarkLagSec).toBe(0);
    expect(swaps[0].riskFlags).toContain('HIGH_SLIPPAGE');
    expect(swaps[0].riskFlags).toContain('LOW_LIQUIDITY_POOL');
    expect(summary.effectiveDragBps).toBeCloseTo((21.92 / 438.77) * 10_000, 0);
  });

  it('keeps cumulative curve strictly monotonic across same-second multi-slot swaps', () => {
    // Two distinct txs in the EXACT same second (different Solana slots), returned newest-first by API
    const slotEarlier = makeTrade({
      id: 'solana_z',
      txHash: 'tx_slot_1',
      blockNumber: 477333255,
      blockTimestamp: '2026-12-04T10:03:25Z',
      volumeInUsd: 100,
      fromTokenAmount: 500_000,
      toTokenAmount: 1.5, // fill 0.0000030 vs bench 0.0000033 -> loss
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });
    const slotLater = makeTrade({
      id: 'solana_a',
      txHash: 'tx_slot_2',
      blockNumber: 477333257,
      blockTimestamp: '2026-12-04T10:03:25Z',
      volumeInUsd: 500,
      fromTokenAmount: 2_500_000,
      toTokenAmount: 7.5, // fill 0.0000030 vs bench 0.0000033 -> larger loss
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });

    const pools = new Map([[POOL_ADDR, makePool({ reserveInUsd: 500_000 })]]);
    const secCandles = new Map<string, OhlcvCandle[]>([
      [POOL_ADDR, [[1796378604, 0.0000033, 0.0000033, 0.0000033, 0.0000033, 1]]],
    ]);

    const { swaps, summary } = auditWalletSwaps([slotLater, slotEarlier], {
      poolsByAddress: pools,
      tokensByAddress: DEFAULT_TOKENS,
      secondCandlesByPool: secCandles,
      minuteCandlesByPool: new Map(),
    });

    const chartOrder = [...swaps].filter(isSwapEligibleForStats).sort(compareSwapsChronological);
    expect(chartOrder[0].txHash).toBe('tx_slot_1');
    expect(chartOrder[1].txHash).toBe('tx_slot_2');
    expect(chartOrder[1].cumulativeSlippageCostUsd).toBeGreaterThan(
      chartOrder[0].cumulativeSlippageCostUsd,
    );
    expect(chartOrder[1].cumulativeSlippageCostUsd).toBeCloseTo(
      summary.totalHiddenSlippageCostUsd,
      6,
    );
  });

  it('does NOT flag LOW_LIQUIDITY_POOL on null or $0 reserves, isolates DECIMAL_MISMATCH, STALE_BENCHMARK, and excludes dust from highRisk/worstSwap', () => {
    const nullReserveTrade = makeTrade({
      id: 't_null_liq',
      txHash: 'tx_null',
      poolAddress: 'PoolNullLiq11111111111111111111111111111111',
      volumeInUsd: 200,
      fromTokenAmount: 1_000_000,
      toTokenAmount: 3.0,
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });
    const zeroReserveTrade = makeTrade({
      id: 't_zero_liq',
      txHash: 'tx_zero',
      poolAddress: 'PoolZeroLiq11111111111111111111111111111111',
      volumeInUsd: 200,
      fromTokenAmount: 1_000_000,
      toTokenAmount: 3.0,
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });
    const decimalBadTrade = makeTrade({
      id: 't_dec_bad',
      txHash: 'tx_dec_bad',
      volumeInUsd: 500,
      fromTokenAmount: 1_000_000,
      toTokenAmount: 0.03, // 100x off vs $500 volume
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0005,
    });
    const dustHighSlipTrade = makeTrade({
      id: 't_dust_high',
      txHash: 'tx_dust',
      volumeInUsd: 2.0, // < $5 dust, non-outlier +300 bps
      fromTokenAmount: 10_000,
      toTokenAmount: 0.03, // fill 0.0000030 vs bench 0.000003093 -> ~300 bps
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });
    const staleBenchTrade = makeTrade({
      id: 't_stale',
      txHash: 'tx_stale',
      poolAddress: 'PoolStale1111111111111111111111111111111111',
      volumeInUsd: 300,
      fromTokenAmount: 1_500_000,
      toTokenAmount: 4.5,
      priceToInUsd: 66.666667,
      priceFromInUsd: 0.0002,
    });

    const pools = new Map<string, PoolMetadata>([
      [POOL_ADDR, makePool({ reserveInUsd: 250_000 })],
      ['PoolNullLiq11111111111111111111111111111111', makePool({ address: 'PoolNullLiq11111111111111111111111111111111', reserveInUsd: null })],
      ['PoolZeroLiq11111111111111111111111111111111', makePool({ address: 'PoolZeroLiq11111111111111111111111111111111', reserveInUsd: 0 })],
      ['PoolStale1111111111111111111111111111111111', makePool({ address: 'PoolStale1111111111111111111111111111111111', reserveInUsd: 250_000 })],
    ]);

    const secCandles = new Map<string, OhlcvCandle[]>([
      [POOL_ADDR, [[1796378604, 0.000003093, 0.000003093, 0.000003093, 0.000003093, 1]]],
      ['PoolNullLiq11111111111111111111111111111111', [[1796378604, 0.000003, 0.000003, 0.000003, 0.000003, 1]]],
      ['PoolZeroLiq11111111111111111111111111111111', [[1796378604, 0.000003, 0.000003, 0.000003, 0.000003, 1]]],
    ]);
    const minCandles = new Map<string, OhlcvCandle[]>([
      // 20 minutes stale -> STALE_BENCHMARK
      ['PoolStale1111111111111111111111111111111111', [[1796378605 - 1260, 0.000004, 0.000004, 0.000004, 0.000004, 1]]],
    ]);

    const { swaps, summary } = auditWalletSwaps(
      [nullReserveTrade, zeroReserveTrade, decimalBadTrade, dustHighSlipTrade, staleBenchTrade],
      {
        poolsByAddress: pools,
        tokensByAddress: DEFAULT_TOKENS,
        secondCandlesByPool: secCandles,
        minuteCandlesByPool: minCandles,
      },
    );

    const rNull = swaps.find((s) => s.id === 't_null_liq')!;
    const rZero = swaps.find((s) => s.id === 't_zero_liq')!;
    const rDec = swaps.find((s) => s.id === 't_dec_bad')!;
    const rDust = swaps.find((s) => s.id === 't_dust_high')!;
    const rStale = swaps.find((s) => s.id === 't_stale')!;

    expect(rNull.riskFlags).not.toContain('LOW_LIQUIDITY_POOL');
    expect(rZero.riskFlags).not.toContain('LOW_LIQUIDITY_POOL');
    expect(rDec.riskFlags).toContain('DECIMAL_MISMATCH');
    expect(rDec.slippageCostUsd).toBeNull();
    expect(rDust.riskFlags).toContain('DUST_TRADE');
    expect(rDust.riskFlags).toContain('HIGH_SLIPPAGE');
    expect(rStale.riskFlags).toContain('STALE_BENCHMARK');
    expect(rStale.isStaleBenchmark).toBe(true);

    // High-risk count, nonDustEligibleCount & worstSwap exclude dust, stale, and decimal-mismatch rows
    expect(summary.highRiskFillCount).toBe(0);
    expect(summary.nonDustEligibleCount).toBe(2);
    expect(summary.worstSwap).toBeNull();
    expect(summary.decimalMismatchCount).toBe(1);
    expect(summary.staleBenchmarkCount).toBe(1);
    // Only the two 0-bps trades + $2 dust (~$0.06) enter totalHiddenSlippageCostUsd; stale & dec-bad excluded
    expect(summary.totalHiddenSlippageCostUsd).toBeLessThan(0.2);
  });

  it('does not dilute effectiveDragBps with large unbenchmarked swaps', () => {
    const benchmarkedSell = makeTrade({
      id: 't_bench',
      txHash: 'tx_bench',
      volumeInUsd: 438.7685,
    });
    const unbenchmarkedWhale = makeTrade({
      id: 't_nobench',
      txHash: 'tx_nobench',
      poolAddress: 'UnindexedPool111111111111111111111111111111',
      volumeInUsd: 100_000,
    });

    const pools = new Map([[POOL_ADDR, makePool()]]);
    const secCandles = new Map<string, OhlcvCandle[]>([
      [POOL_ADDR, [[1796378604, 0.0000031443071466, 0.0000031443071466, 0.0000031443071466, 0.0000031443071466, 0]]],
    ]);

    const { summary } = auditWalletSwaps([benchmarkedSell, unbenchmarkedWhale], {
      poolsByAddress: pools,
      tokensByAddress: DEFAULT_TOKENS,
      secondCandlesByPool: secCandles,
      minuteCandlesByPool: new Map(),
    });

    // Drag should remain ~499.6 bps (21.92 / 438.77), NOT diluted to ~2.2 bps by the unbenchmarked $100k row
    expect(summary.effectiveDragBps).toBeGreaterThan(450);
  });
});

describe('utility helpers', () => {
  it('clusters timestamps tightly for batched OHLCV calls', () => {
    expect(clusterTimestamps([1000, 1200, 1500, 5000, 5100], 700)).toEqual([
      { minTs: 1000, maxTs: 1500 },
      { minTs: 5000, maxTs: 5100 },
    ]);
  });

  it('computes median for odd and even arrays', () => {
    expect(computeMedian([])).toBeNull();
    expect(computeMedian([10, 50, 20])).toBe(20);
    expect(computeMedian([10, 40, 20, 30])).toBe(25);
  });
});

describe('execution grade, AMM split estimator, and cross-pool comparison', () => {
  it('assigns Grade A for tight execution and Grade F for severe thin-pool drag', () => {
    const tight = computeExecutionGrade([], {
      nonDustEligibleCount: 25,
      highRiskFillCount: 0,
      severeSlippageCount: 0,
      volumeWeightedAvgSlippageBps: 4.5,
      totalAdverseSlippageCostUsd: 21.8,
      worstSwapCostUsd: 3.28,
    });
    expect(tight.letter).toBe('A');
    expect(tight.insight).toContain('0 fills above 200 bps');

    const severe = computeExecutionGrade([], {
      nonDustEligibleCount: 23,
      highRiskFillCount: 17,
      severeSlippageCount: 6,
      volumeWeightedAvgSlippageBps: 524.5,
      totalAdverseSlippageCostUsd: 530.96,
      worstSwapCostUsd: 56.87,
    });
    expect(severe.letter).toBe('F');

    const empty = computeExecutionGrade([], {
      nonDustEligibleCount: 0,
      highRiskFillCount: 0,
      severeSlippageCount: 0,
      volumeWeightedAvgSlippageBps: null,
      totalAdverseSlippageCostUsd: 0,
      worstSwapCostUsd: null,
    });
    expect(empty.letter).toBe('N/A');
  });

  it('estimates constant-product AMM price impact and recommended split count accurately', () => {
    // Pool reserve $40,000 => halfReserve = $20,000; $2,000 order => 2000 / 22000 = 909.09 bps
    const plan = estimateAmmSplitPlan(40_000, 2_000, 100);
    expect(plan).not.toBeNull();
    expect(plan!.singleSwapImpactBps).toBeCloseTo(909.09, 1);
    // Max clip for 100 bps (1%) = 20000 * (0.01 / 0.99) = $202.02 => 10 clips
    expect(plan!.maxClipUsd).toBeCloseTo(202.02, 1);
    expect(plan!.recommendedClips).toBe(10);
    expect(plan!.perClipImpactBps).toBeLessThanOrEqual(100);
    expect(plan!.estimatedSavedBps).toBeGreaterThan(800);

    // Deep pool ($20M) with $1,000 order needs 1 clip
    const deep = estimateAmmSplitPlan(20_000_000, 1_000, 100);
    expect(deep!.recommendedClips).toBe(1);
    expect(estimateAmmSplitPlan(0, 1000, 100)).toBeNull();
  });

  it('identifies deeper alternative Solana pools vs already-deepest pools', () => {
    const deeper = compareCrossPoolLiquidity(BASE_MINT, 'PoolShallow', 10_000, [
      { address: 'PoolShallow', name: 'TOK / SOL', dex: 'raydium', reserveInUsd: 10_000, volume24hUsd: 5000 },
      { address: 'PoolDeep', name: 'TOK / SOL', dex: 'orca', reserveInUsd: 80_000, volume24hUsd: 90000 },
    ]);
    expect(deeper.verdict).toBe('deeper_pool_available');
    expect(deeper.depthMultiple).toBeCloseTo(8, 2);
    expect(deeper.bestAlternative?.dex).toBe('orca');

    const alreadyBest = compareCrossPoolLiquidity(BASE_MINT, 'PoolDeep', 37_000, [
      { address: 'PoolDeep', name: 'BB84 / SOL', dex: 'raydium', reserveInUsd: 37_000, volume24hUsd: 58000 },
      { address: 'PoolSmall', name: 'BB84 / SOL', dex: 'meteora', reserveInUsd: 325, volume24hUsd: 0 },
    ]);
    expect(alreadyBest.verdict).toBe('already_deepest');

    const solo = compareCrossPoolLiquidity(BASE_MINT, 'PoolOnly', 6_400, [
      { address: 'PoolOnly', name: 'QUANT / USDC', dex: 'pump-fun', reserveInUsd: 6_400, volume24hUsd: 62000 },
    ]);
    expect(solo.verdict).toBe('no_alternatives');
  });
});
