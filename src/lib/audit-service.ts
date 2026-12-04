import { PublicKey } from '@solana/web3.js';
import {
  clusterTimestamps,
  fetchPoolOhlcvWindow,
  fetchPoolsBatch,
  fetchTokensBatch,
  fetchWalletTrades,
  mergeCandles,
  runWithConcurrency,
  serverCache,
  type RequestTracker,
} from './coingecko';
import {
  auditWalletSwaps,
  buildAuditMethodology,
  hasFreshOneSecondPriorClose,
} from './execution-math';
import type { AuditResponse, OhlcvCandle, TokenMetadata } from './types';

const AUDIT_CACHE_TTL_MS = 120_000;
const REFRESH_COOLDOWN_MS = 30_000;
const MAX_1S_AGE_SEC = 29 * 86_400;
const MAX_1S_CLUSTERS_PER_POOL = 8;

const inFlightAudits = new Map<string, Promise<AuditResponse>>();
const lastRefreshByWallet = new Map<string, number>();

export function isValidSolanaAddress(input: string): boolean {
  const trimmed = input.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    const pk = new PublicKey(trimmed);
    return pk.toBase58() === trimmed;
  } catch {
    return false;
  }
}

export interface AuditWalletOptions {
  limit?: number;
  bypassCache?: boolean;
}

export async function auditSolanaWallet(
  rawWallet: string,
  options: AuditWalletOptions = {},
): Promise<AuditResponse> {
  const wallet = rawWallet.trim();
  if (!isValidSolanaAddress(wallet)) {
    throw new Error('Invalid Solana wallet address (expected Base58 public key).');
  }

  const limit = Math.min(Math.max(options.limit ?? 25, 1), 50);
  const cacheKey = `audit:${wallet}:${limit}`;
  const cached = serverCache.get<AuditResponse>(cacheKey);

  if (options.bypassCache) {
    const lastRefresh = lastRefreshByWallet.get(cacheKey) ?? 0;
    if (cached && Date.now() - lastRefresh < REFRESH_COOLDOWN_MS) {
      return {
        ...cached,
        cached: true,
        warnings: [
          ...cached.warnings,
          'Refresh cooldown active (30s per wallet); served cached audit.',
        ],
      };
    }
    lastRefreshByWallet.set(cacheKey, Date.now());
    if (lastRefreshByWallet.size > 500) {
      const oldestKey = lastRefreshByWallet.keys().next().value;
      if (oldestKey !== undefined) lastRefreshByWallet.delete(oldestKey);
    }
  } else if (cached) {
    return { ...cached, cached: true };
  }

  // Coalesce concurrent requests for the same wallet/limit (singleflight)
  const existingFlight = inFlightAudits.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const workPromise = executeWalletAudit(wallet, limit, cacheKey);
  inFlightAudits.set(cacheKey, workPromise);

  try {
    return await workPromise;
  } finally {
    inFlightAudits.delete(cacheKey);
  }
}

async function executeWalletAudit(
  wallet: string,
  limit: number,
  cacheKey: string,
): Promise<AuditResponse> {
  const tracker: RequestTracker = { apiCallCount: 0 };
  const warnings = new Set<string>();
  const { trades, queryWindow } = await fetchWalletTrades(wallet, limit, tracker);

  if (trades.length === 0) {
    const empty = auditWalletSwaps([], {
      poolsByAddress: new Map(),
      tokensByAddress: new Map(),
      secondCandlesByPool: new Map(),
      minuteCandlesByPool: new Map(),
    });
    const response: AuditResponse = {
      wallet,
      network: 'solana',
      queryWindow,
      auditedAtIso: new Date().toISOString(),
      cached: false,
      apiCallCount: tracker.apiCallCount,
      warnings: [],
      summary: empty.summary,
      swaps: [],
      methodology: buildAuditMethodology(),
    };
    serverCache.set(cacheKey, response, 60_000);
    return response;
  }

  const poolAddresses = [...new Set(trades.map((t) => t.poolAddress))];
  const tokenAddresses = [
    ...new Set(trades.flatMap((t) => [t.fromTokenAddress, t.toTokenAddress])),
  ];

  // Fetch pools with included base/quote tokens first, then only query tokens/multi for any missing mints
  const { pools: poolsByAddress, includedTokens } = await fetchPoolsBatch(
    poolAddresses,
    tracker,
  );

  const tokensByAddress = new Map<string, TokenMetadata>(includedTokens);
  const missingTokens = tokenAddresses.filter((addr) => {
    const t = tokensByAddress.get(addr);
    return !t || !t.symbol || t.decimals === null;
  });

  if (missingTokens.length > 0) {
    const fetchedTokens = await fetchTokensBatch(missingTokens, tracker);
    for (const [addr, meta] of fetchedTokens.entries()) {
      tokensByAddress.set(addr, meta);
    }
  }

  const timestampsByPool = new Map<string, number[]>();
  for (const t of trades) {
    const ts = Math.floor(new Date(t.blockTimestamp).getTime() / 1000);
    if (!Number.isFinite(ts)) continue;
    const arr = timestampsByPool.get(t.poolAddress) ?? [];
    arr.push(ts);
    timestampsByPool.set(t.poolAddress, arr);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const secondCandlesByPool = new Map<string, OhlcvCandle[]>();
  const minuteCandlesByPool = new Map<string, OhlcvCandle[]>();

  // Step 1: Prefer 1s OHLCV for the most recent clusters (up to 8 per pool); overflow goes to 1m
  const secondTasks: Array<() => Promise<void>> = [];
  const poolsNeedingMinuteFallback = new Map<string, number[]>();

  for (const [poolAddress, timestamps] of timestampsByPool.entries()) {
    const recentTimestamps = timestamps.filter((ts) => nowSec - ts <= MAX_1S_AGE_SEC);
    const olderTimestamps = timestamps.filter((ts) => nowSec - ts > MAX_1S_AGE_SEC);

    if (olderTimestamps.length > 0) {
      poolsNeedingMinuteFallback.set(poolAddress, [...olderTimestamps]);
    }

    const clusters = clusterTimestamps(recentTimestamps, 700);
    // Keep up to MAX_1S_CLUSTERS_PER_POOL newest clusters on 1s; downgrade only older overflow clusters
    const secondClusters =
      clusters.length > MAX_1S_CLUSTERS_PER_POOL
        ? clusters.slice(clusters.length - MAX_1S_CLUSTERS_PER_POOL)
        : clusters;
    const overflowClusters =
      clusters.length > MAX_1S_CLUSTERS_PER_POOL
        ? clusters.slice(0, clusters.length - MAX_1S_CLUSTERS_PER_POOL)
        : [];

    if (overflowClusters.length > 0) {
      const existing = poolsNeedingMinuteFallback.get(poolAddress) ?? [];
      for (const c of overflowClusters) {
        for (const ts of recentTimestamps) {
          if (ts >= c.minTs && ts <= c.maxTs && !existing.includes(ts)) {
            existing.push(ts);
          }
        }
      }
      poolsNeedingMinuteFallback.set(poolAddress, existing);
    }

    for (const cluster of secondClusters) {
      secondTasks.push(async () => {
        const span = cluster.maxTs - cluster.minTs;
        const reqLimit = Math.min(Math.max(span + 60, 30), 1000);
        const beforeTs = cluster.maxTs + 2;
        const res = await fetchPoolOhlcvWindow(
          poolAddress,
          'second',
          beforeTs,
          reqLimit,
          tracker,
        );
        if (res.warning) warnings.add(res.warning);
        if (res.candles.length > 0) {
          const prev = secondCandlesByPool.get(poolAddress) ?? [];
          secondCandlesByPool.set(poolAddress, mergeCandles(prev, res.candles));
        }
      });
    }
  }

  await runWithConcurrency(secondTasks, 4);

  // Step 2: Any swap lacking a fresh (<= 60s) 1s prior_interval_close triggers a 1m fetch
  for (const [poolAddress, timestamps] of timestampsByPool.entries()) {
    const secCandles = secondCandlesByPool.get(poolAddress);
    for (const ts of timestamps) {
      if (!hasFreshOneSecondPriorClose(ts, secCandles)) {
        const arr = poolsNeedingMinuteFallback.get(poolAddress) ?? [];
        if (!arr.includes(ts)) arr.push(ts);
        poolsNeedingMinuteFallback.set(poolAddress, arr);
      }
    }
  }

  const minuteTasks: Array<() => Promise<void>> = [];
  for (const [poolAddress, timestamps] of poolsNeedingMinuteFallback.entries()) {
    const clusters = clusterTimestamps(timestamps, 43_200);
    for (const cluster of clusters) {
      minuteTasks.push(async () => {
        const spanMin = Math.ceil((cluster.maxTs - cluster.minTs) / 60);
        const reqLimit = Math.min(Math.max(spanMin + 30, 30), 1000);
        const beforeTs = cluster.maxTs + 60;
        const res = await fetchPoolOhlcvWindow(
          poolAddress,
          'minute',
          beforeTs,
          reqLimit,
          tracker,
        );
        if (res.warning) warnings.add(res.warning);
        if (res.candles.length > 0) {
          const prev = minuteCandlesByPool.get(poolAddress) ?? [];
          minuteCandlesByPool.set(poolAddress, mergeCandles(prev, res.candles));
        }
      });
    }
  }

  await runWithConcurrency(minuteTasks, 4);

  const { swaps, summary } = auditWalletSwaps(trades, {
    poolsByAddress,
    tokensByAddress,
    secondCandlesByPool,
    minuteCandlesByPool,
  });

  const response: AuditResponse = {
    wallet,
    network: 'solana',
    queryWindow,
    auditedAtIso: new Date().toISOString(),
    cached: false,
    apiCallCount: tracker.apiCallCount,
    warnings: [...warnings],
    summary,
    swaps,
    methodology: buildAuditMethodology(),
  };

  const ttlMs = warnings.size > 0 ? 15_000 : AUDIT_CACHE_TTL_MS;
  serverCache.set(cacheKey, response, ttlMs);
  return response;
}
