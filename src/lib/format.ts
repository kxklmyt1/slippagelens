import type { AuditedSwap } from './types';

export function formatUsd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (compact) {
    if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }

  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatAxisUsd(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs}`;
}

export function formatSignedUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (Math.abs(value) < 0.005) return '$0.00';
  const sign = value > 0 ? '+' : '-';
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTokenPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return '—';
  }
  if (value >= 1000) {
    return `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (value >= 1) {
    return `$${value.toFixed(4)}`;
  }
  if (value >= 0.01) {
    return `$${value.toFixed(5)}`;
  }
  if (value >= 0.0001) {
    return `$${value.toFixed(7)}`;
  }
  if (value >= 0.000001) {
    return `$${value.toFixed(8)}`;
  }
  return `$${value.toExponential(3)}`;
}

export function formatQuoteRatio(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return '—';
  }
  if (value >= 1) return value.toFixed(6);
  if (value >= 0.0001) return value.toFixed(8);
  if (value >= 0.0000001) return value.toFixed(10);
  return value.toExponential(4);
}

export function formatBps(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const formatted = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${sign}${formatted} bps`;
}

export function formatPctFromBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '—';
  const pct = bps / 100;
  const sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  return `${sign}${Math.abs(pct).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatTokenAmount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs >= 1) return value.toLocaleString('en-US', { maximumFractionDigits: 3 });
  if (abs >= 0.0001) return value.toFixed(5);
  return value.toExponential(2);
}

export function formatShortAddress(address: string, head = 4, tail = 4): string {
  if (!address || address.length <= head + tail + 3) return address;
  return `${address.slice(0, head)}...${address.slice(-tail)}`;
}

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${month} ${day} ${hh}:${mm}:${ss}`;
}

const PLAIN_NUMBER_PATTERN = /^[+-]?\d+(\.\d+)?$/;
const FORMULA_PREFIX_PATTERN = /^\s*[=+\-@]|^[\t\r]/;

/**
 * Escapes RFC-4180 CSV cells and neutralizes spreadsheet formula injection
 * on non-numeric strings starting with =, +, -, @ (even after spaces), tab, or CR.
 */
export function escapeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (
    s.length > 0 &&
    FORMULA_PREFIX_PATTERN.test(s) &&
    !PLAIN_NUMBER_PATTERN.test(s.trim())
  ) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function swapsToCsv(swaps: AuditedSwap[]): string {
  const headers = [
    'timestamp_utc',
    'tx_hash',
    'solscan_url',
    'pool_name',
    'pool_address',
    'dex',
    'pool_reserve_usd',
    'side',
    'base_symbol',
    'base_decimals',
    'base_amount',
    'quote_symbol',
    'quote_decimals',
    'quote_amount',
    'volume_usd',
    'fill_price_in_quote',
    'fill_price_usd',
    'benchmark_price_in_quote',
    'benchmark_price_usd',
    'benchmark_timestamp_utc',
    'benchmark_timeframe',
    'benchmark_source',
    'benchmark_lag_sec',
    'is_stale_benchmark',
    'decimal_check_passed',
    'slippage_bps',
    'slippage_cost_usd',
    'cumulative_slippage_cost_usd',
    'pool_fee_pct',
    'estimated_fee_drag_usd',
    'tx_leg_count',
    'risk_flags',
  ];

  const rows = swaps.map((s) => [
    s.timestampIso,
    s.txHash,
    s.solscanUrl,
    s.poolName,
    s.poolAddress,
    s.dex,
    s.poolReserveUsd ?? '',
    s.side,
    s.baseToken.symbol,
    s.baseToken.decimals ?? '',
    s.baseToken.amount,
    s.quoteToken.symbol,
    s.quoteToken.decimals ?? '',
    s.quoteToken.amount,
    s.volumeUsd.toFixed(4),
    s.fillPriceInQuote,
    s.fillPriceUsd,
    s.benchmarkPriceInQuote ?? '',
    s.benchmarkPriceUsd ?? '',
    s.benchmarkTimestampIso ?? '',
    s.benchmarkTimeframe ?? '',
    s.benchmarkSource,
    s.benchmarkLagSec ?? '',
    s.isStaleBenchmark,
    s.decimalCheckPassed,
    s.slippageBps !== null ? s.slippageBps.toFixed(2) : '',
    s.slippageCostUsd !== null ? s.slippageCostUsd.toFixed(4) : '',
    s.cumulativeSlippageCostUsd.toFixed(4),
    s.poolFeePercentage ?? '',
    s.estimatedFeeDragUsd !== null ? s.estimatedFeeDragUsd.toFixed(4) : '',
    s.txLegCount,
    s.riskFlags.join('|'),
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

const SOLANA_MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface JupiterExecutionLinks {
  swapUrl: string;
  recurringUrl: string;
  limitUrl: string;
}

/**
 * Builds validated Jupiter frontend deep links for a Solana token pair.
 * Returns null if either mint is not a valid Base58 Solana address or if both match.
 */
export function buildJupiterExecutionLinks(
  inputMint: string,
  outputMint: string,
): JupiterExecutionLinks | null {
  const inMint = inputMint.trim();
  const outMint = outputMint.trim();
  if (
    !SOLANA_MINT_PATTERN.test(inMint) ||
    !SOLANA_MINT_PATTERN.test(outMint) ||
    inMint === outMint
  ) {
    return null;
  }
  const pair = `${inMint}-${outMint}`;
  return {
    swapUrl: `https://jup.ag/swap/${pair}`,
    recurringUrl: `https://jup.ag/recurring/${pair}`,
    limitUrl: `https://jup.ag/limit/${pair}`,
  };
}
