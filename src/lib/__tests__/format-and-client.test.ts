import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildJupiterExecutionLinks,
  escapeCsvCell,
  formatAxisUsd,
  formatBps,
  formatPctFromBps,
  formatQuoteRatio,
  formatSignedUsd,
  formatTokenAmount,
  formatTokenPrice,
  swapsToCsv,
} from '../format';
import { auditSolanaWallet, isValidSolanaAddress } from '../audit-service';
import { fetchPoolsBatch, fetchTokensBatch, fetchWalletTrades, serverCache } from '../coingecko';
import type { AuditedSwap } from '../types';

describe('format helpers & CSV injection protection', () => {
  it('neutralizes spreadsheet formula prefixes while keeping plain numbers intact', () => {
    expect(escapeCsvCell('=HYPERLINK("https://evil.test","claim")')).toBe(
      `"'=HYPERLINK(""https://evil.test"",""claim"")"`,
    );
    expect(escapeCsvCell(' =HYPERLINK("https://evil.test","claim")')).toBe(
      `"' =HYPERLINK(""https://evil.test"",""claim"")"`,
    );
    expect(escapeCsvCell('=cmd|/C calc!A0 / SOL')).toBe("'=cmd|/C calc!A0 / SOL");
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('-12.34')).toBe('-12.34');
    expect(escapeCsvCell('438.77')).toBe('438.77');
  });

  it('formats zero token amounts, bps thousands separators, and negative chart axes cleanly', () => {
    expect(formatTokenAmount(0)).toBe('0');
    expect(formatTokenAmount(1_250_000)).toBe('1.25M');
    expect(formatBps(1480)).toBe('+1,480.0 bps');
    expect(formatBps(-12.4)).toBe('-12.4 bps');
    expect(formatAxisUsd(-12)).toBe('-$12');
    expect(formatAxisUsd(1500)).toBe('$1.5k');
  });

  it('formats signed USD, percentages, token prices, and quote ratios safely', () => {
    expect(formatSignedUsd(0.001)).toBe('$0.00');
    expect(formatSignedUsd(28.36)).toBe('+$28.36');
    expect(formatSignedUsd(-4.5)).toBe('-$4.50');
    expect(formatPctFromBps(619.24)).toBe('+6.19%');
    expect(formatPctFromBps(-15)).toBe('-0.15%');
    expect(formatTokenPrice(0.0000327)).toBe('$0.00003270');
    expect(formatTokenPrice(0)).toBe('—');
    expect(formatQuoteRatio(4.8844e-7)).toBe('0.0000004884');
    expect(formatQuoteRatio(null)).toBe('—');
  });

  it('neutralizes malicious token symbols inside swapsToCsv output', () => {
    const fakeRow: AuditedSwap = {
      id: 'id_1',
      txHash: 'hash_1',
      solscanUrl: 'https://solscan.io/tx/hash_1',
      blockNumber: 123,
      timestampIso: '2026-12-04T10:00:00Z',
      timestampSec: 1796378400,
      poolAddress: 'pool_1',
      poolName: '=cmd|/C calc!A0 / SOL',
      dex: 'raydium',
      poolReserveUsd: 10000,
      poolFeePercentage: null,
      side: 'buy',
      reportedKind: 'buy',
      sideCorrected: false,
      baseToken: {
        address: 'b1',
        symbol: '=HYPERLINK("https://evil.test","claim")',
        name: 'Bad',
        decimals: 6,
        amount: 100,
        imageUrl: null,
      },
      quoteToken: {
        address: 'q1',
        symbol: 'SOL',
        name: 'SOL',
        decimals: 9,
        amount: 1,
        imageUrl: null,
      },
      volumeUsd: 100,
      fillPriceInQuote: 0.01,
      fillPriceUsd: 1,
      benchmarkPriceInQuote: 0.009,
      benchmarkPriceUsd: 0.9,
      benchmarkTimestampSec: 1796378399,
      benchmarkTimestampIso: '2026-12-04T09:59:59Z',
      benchmarkTimeframe: '1s',
      benchmarkSource: 'prior_interval_close',
      benchmarkLagSec: 1,
      isStaleBenchmark: false,
      slippageBps: 1111.11,
      slippagePct: 11.1111,
      slippageCostUsd: 10,
      cumulativeSlippageCostUsd: 10,
      poolFeeBps: null,
      estimatedFeeDragUsd: null,
      feeNote: 'embedded',
      txLegCount: 1,
      txLegIndex: 1,
      isDust: false,
      isOutlier: false,
      isAnomalous: false,
      decimalCheckPassed: true,
      riskFlags: ['SEVERE_SLIPPAGE'],
      methodologyNote: 'note',
    };

    const csv = swapsToCsv([fakeRow]);
    expect(csv).toContain("'=cmd|/C calc!A0 / SOL");
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.test"",""claim"")"`);
    expect(csv).toContain('decimal_check_passed');
    expect(csv).toContain('is_stale_benchmark');
  });
});

describe('isValidSolanaAddress', () => {
  it('accepts valid Base58 Solana public keys and rejects invalid strings', () => {
    expect(isValidSolanaAddress('Hg6xLWjinafN9UWitaVVRoGDw5rQhpwiPfHwmAjQcpeJ')).toBe(true);
    expect(isValidSolanaAddress('So11111111111111111111111111111111111111112')).toBe(true);
    expect(isValidSolanaAddress('0x7942262a7a5637e6eb0eec9b91b55ec232141f87')).toBe(false);
    expect(isValidSolanaAddress('not-a-wallet')).toBe(false);
    expect(isValidSolanaAddress('')).toBe(false);
  });
});

describe('buildJupiterExecutionLinks', () => {
  const SOL = 'So11111111111111111111111111111111111111112';
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

  it('builds Swap, Recurring (DCA), and Limit URLs for valid Solana mint pairs', () => {
    const links = buildJupiterExecutionLinks(SOL, USDC);
    expect(links).toEqual({
      swapUrl: `https://jup.ag/swap/${SOL}-${USDC}`,
      recurringUrl: `https://jup.ag/recurring/${SOL}-${USDC}`,
      limitUrl: `https://jup.ag/limit/${SOL}-${USDC}`,
    });
  });

  it('returns null for identical or invalid mint addresses', () => {
    expect(buildJupiterExecutionLinks(SOL, SOL)).toBeNull();
    expect(buildJupiterExecutionLinks('not-a-mint', USDC)).toBeNull();
    expect(buildJupiterExecutionLinks(SOL, '')).toBeNull();
  });
});

describe('fetchWalletTrades & auditSolanaWallet guards', () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.COINGECKO_API_KEY;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.COINGECKO_API_KEY = originalKey;
    serverCache.clear();
    vi.restoreAllMocks();
  });

  const makeRawTrade = (id: string, ts: string) => ({
    id,
    type: 'trade',
    attributes: {
      pool_address: 'Pool111111111111111111111111111111111111111',
      pool_dex: 'raydium',
      block_number: 100,
      block_timestamp: ts,
      tx_hash: `hash_${id}`,
      tx_from_address: 'Hg6xLWjinafN9UWitaVVRoGDw5rQhpwiPfHwmAjQcpeJ',
      kind: 'buy',
      from_token_address: 'So11111111111111111111111111111111111111112',
      to_token_address: 'BB843oCDKgqZyQXiGfF5RAHF1ZYsEBQx8oxGq5dPZqHq',
      from_token_amount: '1',
      to_token_amount: '100',
      price_from_in_usd: '100',
      price_to_in_usd: '1',
      price_from_in_currency_token: '1',
      price_to_in_currency_token: '0.01',
      volume_in_usd: '100',
      is_anomalous: false,
    },
  });

  it('expands to 29d and deduplicates by id when 7d returns fewer than 10 trades', async () => {
    process.env.COINGECKO_API_KEY = 'test-key-unit';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [makeRawTrade('t_recent', '2026-12-04T10:00:00Z')],
            meta: { next_cursor: null },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              makeRawTrade('t_recent', '2026-12-04T10:00:00Z'),
              makeRawTrade('t_older_1', '2026-11-20T10:00:00Z'),
              makeRawTrade('t_older_2', '2026-11-18T10:00:00Z'),
            ],
            meta: { next_cursor: null },
          }),
          { status: 200 },
        ),
      );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tracker = { apiCallCount: 0 };
    const res = await fetchWalletTrades(
      'Hg6xLWjinafN9UWitaVVRoGDw5rQhpwiPfHwmAjQcpeJ',
      25,
      tracker,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.queryWindow).toBe('30d');
    expect(res.trades.map((t) => t.id)).toEqual(['t_recent', 't_older_1', 't_older_2']);
  });

  it('coalesces concurrent audits for the same wallet via singleflight and enforces refresh cooldown', async () => {
    process.env.COINGECKO_API_KEY = 'test-key-unit';
    const wallet = '7dr5Lhv7jKB1iMfgiBVa7HtYp6oR6FvScsGxQumkkeEy';

    const fetchMock = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ data: [], meta: { next_cursor: null } }), {
        status: 200,
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Two concurrent calls share 1 in-flight execution (2 calls inside: 7d empty -> 29d empty)
    const [a, b] = await Promise.all([
      auditSolanaWallet(wallet, { limit: 25 }),
      auditSolanaWallet(wallet, { limit: 25 }),
    ]);
    expect(a.wallet).toBe(wallet);
    expect(b.wallet).toBe(wallet);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Immediate refresh within 30s cooldown serves cached response with cooldown warning
    await auditSolanaWallet(wallet, { limit: 25, bypassCache: true });
    const callsAfterFirstRefresh = fetchMock.mock.calls.length;
    const cooled = await auditSolanaWallet(wallet, { limit: 25, bypassCache: true });
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirstRefresh);
    expect(cooled.cached).toBe(true);
    expect(cooled.warnings.some((w) => w.includes('cooldown'))).toBe(true);
  });

  it('does not let pools/multi included tokens with null decimals poison tokens/multi fallback', async () => {
    process.env.COINGECKO_API_KEY = 'test-key-unit';
    const poolAddr = 'PoolTest11111111111111111111111111111111111';
    const tokenAddr = 'TokenTest1111111111111111111111111111111111';

    const fetchMock = vi
      .fn()
      // 1. pools/multi returns included token with decimals: null
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${poolAddr}`,
                type: 'pool',
                attributes: {
                  address: poolAddr,
                  name: 'TOK / SOL',
                  reserve_in_usd: '100000',
                  pool_fee_percentage: null,
                },
                relationships: {
                  base_token: { data: { id: `solana_${tokenAddr}` } },
                  quote_token: { data: { id: 'solana_So11111111111111111111111111111111111111112' } },
                  dex: { data: { id: 'raydium' } },
                },
              },
            ],
            included: [
              {
                id: `solana_${tokenAddr}`,
                type: 'token',
                attributes: {
                  address: tokenAddr,
                  symbol: 'TOK',
                  name: 'Test Token',
                  decimals: null,
                  image_url: null,
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      // 2. tokens/multi returns complete decimals: 6
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${tokenAddr}`,
                type: 'token',
                attributes: {
                  address: tokenAddr,
                  symbol: 'TOK',
                  name: 'Test Token',
                  decimals: 6,
                  image_url: null,
                  price_usd: '0.5',
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tracker = { apiCallCount: 0 };
    const { includedTokens } = await fetchPoolsBatch([poolAddr], tracker);
    expect(includedTokens.get(tokenAddr)?.decimals).toBeNull();

    // Must still call /tokens/multi rather than hitting a poisoned null-decimals cache entry
    const resolved = await fetchTokensBatch([tokenAddr], tracker);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(resolved.get(tokenAddr)?.decimals).toBe(6);
  });

  it('rejects invalid Solana addresses before making any upstream request', async () => {
    process.env.COINGECKO_API_KEY = 'test-key-unit';
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(auditSolanaWallet('invalid-address')).rejects.toThrow(
      'Invalid Solana wallet address',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
