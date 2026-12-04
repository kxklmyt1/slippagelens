import type {
  AlternativePoolInfo,
  OhlcvCandle,
  PoolMetadata,
  RawWalletTrade,
  TokenMetadata,
} from './types';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/coingecko.ts must only be imported on the server.');
}

const COINGECKO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const DEFAULT_CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RETRY_ATTEMPTS = 2; // Up to 3 total attempts (initial + 2 retries)

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 600) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }
}

export const serverCache = new TtlCache(600);

export class CoinGeckoApiError extends Error {
  readonly status: number;
  readonly endpoint: string;

  constructor(status: number, endpoint: string, detail: string) {
    super(`CoinGecko API ${status} on ${endpoint}: ${detail}`);
    this.name = 'CoinGeckoApiError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

export class ServerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerConfigError';
  }
}

function getApiKey(): string {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) {
    throw new ServerConfigError(
      'Missing COINGECKO_API_KEY in server environment.',
    );
  }
  return key;
}

export interface RequestTracker {
  apiCallCount: number;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function computeBackoffMs(attempt: number, retryAfterHeader: string | null): number {
  if (retryAfterHeader) {
    const parsed = Number(retryAfterHeader);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(Math.max(parsed * 1000, 300), 2500);
    }
  }
  const base = 350 * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 200);
  return Math.min(base + jitter, 2500);
}

async function fetchCoinGeckoJson<T>(
  endpoint: string,
  tracker?: RequestTracker,
): Promise<T> {
  const apiKey = getApiKey();
  const url = `${COINGECKO_BASE_URL}${endpoint}`;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS + 1; attempt += 1) {
    if (tracker) tracker.apiCallCount += 1;

    try {
      const response = await fetch(url, {
        headers: {
          'x-cg-pro-api-key': apiKey,
          accept: 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (isRetryableStatus(response.status) && attempt <= MAX_RETRY_ATTEMPTS) {
        const waitMs = computeBackoffMs(attempt, response.headers.get('retry-after'));
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      if (!response.ok) {
        const text = await response.text();
        throw new CoinGeckoApiError(response.status, endpoint, text.slice(0, 240));
      }

      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof CoinGeckoApiError) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt <= MAX_RETRY_ATTEMPTS) {
        const waitMs = computeBackoffMs(attempt, null);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
    }
  }

  throw new CoinGeckoApiError(
    504,
    endpoint,
    lastError?.message || 'Upstream request timed out after retries',
  );
}

function toFiniteNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function stripNetworkPrefix(id: string | undefined | null): string | null {
  if (!id) return null;
  const idx = id.indexOf('_');
  return idx >= 0 ? id.slice(idx + 1) : id;
}

interface CgWalletTradesResponse {
  data: Array<{
    id: string;
    type: string;
    attributes: {
      pool_address: string;
      pool_dex: string;
      block_number: number;
      block_timestamp: string;
      tx_hash: string;
      tx_from_address: string;
      kind: 'buy' | 'sell';
      from_token_address: string;
      to_token_address: string;
      from_token_amount: string;
      to_token_amount: string;
      price_from_in_usd: string;
      price_to_in_usd: string;
      price_from_in_currency_token: string;
      price_to_in_currency_token: string;
      volume_in_usd: string;
      is_anomalous: boolean;
    };
  }>;
  meta: {
    next_cursor: string | null;
  };
}

/**
 * Fetches recent Solana DEX trades for a wallet.
 * Queries the default 7-day window first; if fewer than min(limit, 10) trades return,
 * extends to an explicit 29-day window and deduplicates by trade id so a single recent
 * dust swap never traps the audit in a near-empty 7-day window.
 */
export async function fetchWalletTrades(
  walletAddress: string,
  limit = 25,
  tracker?: RequestTracker,
): Promise<{ trades: RawWalletTrade[]; queryWindow: '7d' | '30d' }> {
  const perPage = Math.min(Math.max(limit, 1), 100);
  const mapTrades = (resp: CgWalletTradesResponse): RawWalletTrade[] =>
    (resp.data ?? []).map((item) => ({
      id: item.id,
      poolAddress: item.attributes.pool_address,
      poolDex: item.attributes.pool_dex,
      blockNumber: item.attributes.block_number,
      blockTimestamp: item.attributes.block_timestamp,
      txHash: item.attributes.tx_hash,
      txFromAddress: item.attributes.tx_from_address,
      kind: item.attributes.kind === 'sell' ? 'sell' : 'buy',
      fromTokenAddress: item.attributes.from_token_address,
      toTokenAddress: item.attributes.to_token_address,
      fromTokenAmount: toFiniteNumber(item.attributes.from_token_amount),
      toTokenAmount: toFiniteNumber(item.attributes.to_token_amount),
      priceFromInUsd: toFiniteNumber(item.attributes.price_from_in_usd),
      priceToInUsd: toFiniteNumber(item.attributes.price_to_in_usd),
      priceFromInCurrencyToken: toFiniteNumber(
        item.attributes.price_from_in_currency_token,
      ),
      priceToInCurrencyToken: toFiniteNumber(
        item.attributes.price_to_in_currency_token,
      ),
      volumeInUsd: toFiniteNumber(item.attributes.volume_in_usd),
      isAnomalous: Boolean(item.attributes.is_anomalous),
    }));

  const recent = await fetchCoinGeckoJson<CgWalletTradesResponse>(
    `/onchain/networks/solana/wallets/${encodeURIComponent(walletAddress)}/trades?per_page=${perPage}`,
    tracker,
  );
  const recentTrades = mapTrades(recent);

  const minSatisfactoryCount = Math.min(perPage, 10);
  if (recentTrades.length >= minSatisfactoryCount) {
    return { trades: recentTrades.slice(0, perPage), queryWindow: '7d' };
  }

  const now = new Date();
  const twentyNineDaysAgo = new Date(now.getTime() - 29 * 86_400 * 1000);
  const toIso = now.toISOString().slice(0, 16);
  const fromIso = twentyNineDaysAgo.toISOString().slice(0, 16);

  const extended = await fetchCoinGeckoJson<CgWalletTradesResponse>(
    `/onchain/networks/solana/wallets/${encodeURIComponent(walletAddress)}/trades?per_page=${perPage}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
    tracker,
  );
  const extendedTrades = mapTrades(extended);

  const deduped = new Map<string, RawWalletTrade>();
  for (const t of recentTrades) deduped.set(t.id, t);
  for (const t of extendedTrades) {
    if (!deduped.has(t.id)) deduped.set(t.id, t);
  }

  const merged = [...deduped.values()]
    .sort((a, b) => {
      const ta = new Date(a.blockTimestamp).getTime();
      const tb = new Date(b.blockTimestamp).getTime();
      if (tb !== ta) return tb - ta;
      return b.blockNumber - a.blockNumber;
    })
    .slice(0, perPage);

  return {
    trades: merged,
    queryWindow: '30d',
  };
}

interface CgPoolsMultiResponse {
  data: Array<{
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      reserve_in_usd: string | null;
      pool_fee_percentage: string | null;
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: Array<{
    id: string;
    type: string;
    attributes?: {
      address?: string;
      symbol?: string;
      name?: string;
      decimals?: number | null;
      image_url?: string | null;
    };
  }>;
}

export async function fetchPoolsBatch(
  poolAddresses: string[],
  tracker?: RequestTracker,
): Promise<{
  pools: Map<string, PoolMetadata>;
  includedTokens: Map<string, TokenMetadata>;
}> {
  const pools = new Map<string, PoolMetadata>();
  const includedTokens = new Map<string, TokenMetadata>();
  const unique = [...new Set(poolAddresses.filter(Boolean))];
  const uncached: string[] = [];

  for (const addr of unique) {
    const cached = serverCache.get<PoolMetadata>(`pool:${addr}`);
    if (cached) {
      pools.set(addr, cached);
      if (cached.baseTokenAddress) {
        const bt = serverCache.get<TokenMetadata>(`token:${cached.baseTokenAddress}`);
        if (bt) includedTokens.set(bt.address, bt);
      }
      if (cached.quoteTokenAddress) {
        const qt = serverCache.get<TokenMetadata>(`token:${cached.quoteTokenAddress}`);
        if (qt) includedTokens.set(qt.address, qt);
      }
    } else {
      uncached.push(addr);
    }
  }

  for (let i = 0; i < uncached.length; i += 50) {
    const chunk = uncached.slice(i, i + 50);
    const resp = await fetchCoinGeckoJson<CgPoolsMultiResponse>(
      `/onchain/networks/solana/pools/multi/${chunk.map(encodeURIComponent).join(',')}?include=base_token,quote_token,dex`,
      tracker,
    );

    for (const inc of resp.included ?? []) {
      if (inc.type === 'token' && inc.attributes?.address) {
        const tokenMeta: TokenMetadata = {
          address: inc.attributes.address,
          symbol: inc.attributes.symbol || '',
          name: inc.attributes.name || inc.attributes.symbol || '',
          decimals: inc.attributes.decimals ?? null,
          imageUrl: inc.attributes.image_url ?? null,
          priceUsd: null,
        };
        if (tokenMeta.symbol) {
          includedTokens.set(tokenMeta.address, tokenMeta);
          // Only cache globally when decimals are populated so /tokens/multi fallback isn't bypassed
          if (tokenMeta.decimals !== null) {
            serverCache.set(`token:${tokenMeta.address}`, tokenMeta, 300_000);
          }
        }
      }
    }

    for (const item of resp.data ?? []) {
      const baseAddr = stripNetworkPrefix(item.relationships?.base_token?.data?.id);
      const quoteAddr = stripNetworkPrefix(item.relationships?.quote_token?.data?.id);
      const meta: PoolMetadata = {
        address: item.attributes.address,
        name: item.attributes.name,
        dex: item.relationships?.dex?.data?.id || 'unknown',
        reserveInUsd: toNullableNumber(item.attributes.reserve_in_usd),
        poolFeePercentage: toNullableNumber(item.attributes.pool_fee_percentage),
        baseTokenAddress: baseAddr,
        quoteTokenAddress: quoteAddr,
        baseSymbol: baseAddr ? (includedTokens.get(baseAddr)?.symbol ?? null) : null,
        quoteSymbol: quoteAddr ? (includedTokens.get(quoteAddr)?.symbol ?? null) : null,
      };
      serverCache.set(`pool:${meta.address}`, meta, 300_000);
      pools.set(meta.address, meta);
    }
  }

  return { pools, includedTokens };
}

interface CgTokensMultiResponse {
  data: Array<{
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      symbol: string;
      decimals: number | null;
      image_url: string | null;
      price_usd: string | null;
    };
  }>;
}

export async function fetchTokensBatch(
  tokenAddresses: string[],
  tracker?: RequestTracker,
): Promise<Map<string, TokenMetadata>> {
  const result = new Map<string, TokenMetadata>();
  const unique = [...new Set(tokenAddresses.filter(Boolean))];
  const uncached: string[] = [];

  for (const addr of unique) {
    const cached = serverCache.get<TokenMetadata>(`token:${addr}`);
    if (cached && cached.decimals !== null) {
      result.set(addr, cached);
    } else {
      uncached.push(addr);
    }
  }

  for (let i = 0; i < uncached.length; i += 50) {
    const chunk = uncached.slice(i, i + 50);
    const resp = await fetchCoinGeckoJson<CgTokensMultiResponse>(
      `/onchain/networks/solana/tokens/multi/${chunk.map(encodeURIComponent).join(',')}`,
      tracker,
    );

    for (const item of resp.data ?? []) {
      const meta: TokenMetadata = {
        address: item.attributes.address,
        symbol: item.attributes.symbol,
        name: item.attributes.name,
        decimals: item.attributes.decimals,
        imageUrl: item.attributes.image_url,
        priceUsd: toNullableNumber(item.attributes.price_usd),
      };
      serverCache.set(`token:${meta.address}`, meta, 300_000);
      result.set(meta.address, meta);
    }
  }

  return result;
}

interface CgOhlcvResponse {
  data: {
    id: string;
    type: string;
    attributes: {
      ohlcv_list: OhlcvCandle[];
    };
  };
}

export interface TimeCluster {
  minTs: number;
  maxTs: number;
}

/**
 * Groups trade timestamps for one pool into tight windows so nearby swaps
 * in the same pool share a single OHLCV call.
 */
export function clusterTimestamps(
  timestamps: number[],
  maxSpanSec: number,
): TimeCluster[] {
  if (timestamps.length === 0) return [];
  const sorted = [...timestamps].sort((a, b) => a - b);
  const clusters: TimeCluster[] = [{ minTs: sorted[0], maxTs: sorted[0] }];

  for (let i = 1; i < sorted.length; i++) {
    const ts = sorted[i];
    const current = clusters[clusters.length - 1];
    if (ts - current.minTs <= maxSpanSec) {
      current.maxTs = ts;
    } else {
      clusters.push({ minTs: ts, maxTs: ts });
    }
  }

  return clusters;
}

export interface OhlcvFetchResult {
  candles: OhlcvCandle[];
  warning?: string;
}

export async function fetchPoolOhlcvWindow(
  poolAddress: string,
  timeframe: 'second' | 'minute',
  beforeTimestampSec: number,
  limit: number,
  tracker?: RequestTracker,
): Promise<OhlcvFetchResult> {
  const intervalSec = timeframe === 'second' ? 1 : 60;
  const bucketBefore = Math.ceil(beforeTimestampSec / intervalSec) * intervalSec;
  const clampedLimit = Math.min(Math.max(limit, 5), 1000);
  const cacheKey = `ohlcv:${poolAddress}:${timeframe}:${bucketBefore}:${clampedLimit}`;

  const cached = serverCache.get<OhlcvCandle[]>(cacheKey);
  if (cached) return { candles: cached };

  const endpoint =
    `/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}` +
    `/ohlcv/${timeframe}?aggregate=1&limit=${clampedLimit}` +
    `&before_timestamp=${bucketBefore}&currency=token&token=base&include_empty_intervals=true`;

  try {
    const resp = await fetchCoinGeckoJson<CgOhlcvResponse>(endpoint, tracker);
    const list = resp.data?.attributes?.ohlcv_list ?? [];
    serverCache.set(cacheKey, list, 300_000);
    return { candles: list };
  } catch (err) {
    if (err instanceof CoinGeckoApiError) {
      if (err.status === 401 || err.status === 403) {
        throw err;
      }
      if (err.status === 404) {
        serverCache.set(cacheKey, [], 120_000);
        return { candles: [] };
      }
      const shortPool = `${poolAddress.slice(0, 4)}...${poolAddress.slice(-4)}`;
      return {
        candles: [],
        warning: `Skipped ${timeframe === 'second' ? '1s' : '1m'} benchmark for pool ${shortPool} (upstream HTTP ${err.status}).`,
      };
    }
    const shortPool = `${poolAddress.slice(0, 4)}...${poolAddress.slice(-4)}`;
    return {
      candles: [],
      warning: `Skipped ${timeframe === 'second' ? '1s' : '1m'} benchmark for pool ${shortPool} (request timed out).`,
    };
  }
}

export async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency = DEFAULT_CONCURRENCY,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < tasks.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await tasks[idx]();
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, tasks.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

interface CgTokenTopPoolsResponse {
  data: Array<{
    id: string;
    type: string;
    attributes: {
      address: string;
      name: string;
      reserve_in_usd: string | null;
      volume_usd?: {
        h24?: string | null;
      };
    };
    relationships?: {
      dex?: { data?: { id?: string } };
    };
  }>;
}

export async function fetchTokenTopPools(
  tokenAddress: string,
  tracker?: RequestTracker,
): Promise<AlternativePoolInfo[]> {
  const cacheKey = `token_pools:${tokenAddress}`;
  const cached = serverCache.get<AlternativePoolInfo[]>(cacheKey);
  if (cached) return cached;

  const endpoint = `/onchain/networks/solana/tokens/${encodeURIComponent(tokenAddress)}/pools?page=1&sort=h24_volume_usd_desc`;
  const resp = await fetchCoinGeckoJson<CgTokenTopPoolsResponse>(endpoint, tracker);

  const pools: AlternativePoolInfo[] = (resp.data ?? []).map((item) => ({
    address: item.attributes.address,
    name: item.attributes.name,
    dex: item.relationships?.dex?.data?.id || 'unknown',
    reserveInUsd: toFiniteNumber(item.attributes.reserve_in_usd),
    volume24hUsd: toFiniteNumber(item.attributes.volume_usd?.h24),
  }));

  serverCache.set(cacheKey, pools, 300_000);
  return pools;
}

export function mergeCandles(existing: OhlcvCandle[], incoming: OhlcvCandle[]): OhlcvCandle[] {
  const byTs = new Map<number, OhlcvCandle>();
  for (const c of existing) byTs.set(c[0], c);
  for (const c of incoming) byTs.set(c[0], c);
  return [...byTs.values()].sort((a, b) => b[0] - a[0]);
}
