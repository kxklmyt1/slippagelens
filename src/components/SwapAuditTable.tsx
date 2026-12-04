'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, ExternalLink, Layers } from 'lucide-react';
import type {
  AuditResponse,
  AuditedSwap,
  CrossPoolComparison,
  RiskFlag,
} from '@/lib/types';
import {
  formatBps,
  formatPctFromBps,
  formatQuoteRatio,
  formatSignedUsd,
  formatTokenAmount,
  formatTokenPrice,
  formatUsd,
  formatUtcTimestamp,
  swapsToCsv,
} from '@/lib/format';

interface SwapAuditTableProps {
  audit: AuditResponse;
}

type FilterKey = 'all' | 'high_risk' | 'multi_hop' | 'low_liq';

const FLAG_STYLES: Record<RiskFlag, { label: string; className: string }> = {
  SEVERE_SLIPPAGE: {
    label: 'SEVERE >500',
    className: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  HIGH_SLIPPAGE: {
    label: 'HIGH >200',
    className: 'border-orange-500/40 bg-orange-500/15 text-orange-300',
  },
  LOW_LIQUIDITY_POOL: {
    label: 'LOW LIQ',
    className: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  },
  INSUFFICIENT_BENCHMARK_DATA: {
    label: 'NO BENCHMARK',
    className: 'border-slate-500/40 bg-slate-500/15 text-slate-300',
  },
  STALE_BENCHMARK: {
    label: 'STALE >10M',
    className: 'border-yellow-500/40 bg-yellow-500/10 text-yellow-300',
  },
  DECIMAL_MISMATCH: {
    label: 'DEC MISMATCH',
    className: 'border-red-500/50 bg-red-500/15 text-red-200',
  },
  MULTI_HOP_LEG: {
    label: 'MULTI-HOP',
    className: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
  },
  DUST_TRADE: {
    label: 'DUST <$5',
    className: 'border-slate-600 bg-slate-800/70 text-slate-400',
  },
  OUTLIER_SLIPPAGE: {
    label: 'OUTLIER',
    className: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
  ANOMALOUS_TRADE: {
    label: 'ANOMALOUS',
    className: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
};

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatReserveLabel(reserveUsd: number | null): string {
  if (reserveUsd === null) return 'N/A';
  if (reserveUsd === 0) return '$0 (migrated/empty)';
  return formatUsd(reserveUsd, true);
}

export function SwapAuditTable({ audit }: SwapAuditTableProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [crossPoolState, setCrossPoolState] = useState<
    Record<
      string,
      { loading: boolean; data?: CrossPoolComparison; error?: string }
    >
  >({});

  const filteredSwaps = useMemo<AuditedSwap[]>(() => {
    if (filter === 'all') return audit.swaps;
    if (filter === 'high_risk') {
      return audit.swaps.filter(
        (s) =>
          !s.isDust &&
          (s.riskFlags.includes('HIGH_SLIPPAGE') ||
            s.riskFlags.includes('SEVERE_SLIPPAGE')),
      );
    }
    if (filter === 'multi_hop') {
      return audit.swaps.filter((s) => s.riskFlags.includes('MULTI_HOP_LEG'));
    }
    return audit.swaps.filter((s) => s.riskFlags.includes('LOW_LIQUIDITY_POOL'));
  }, [audit.swaps, filter]);

  const handleExportCsv = () => {
    const csv = swapsToCsv(filteredSwaps);
    triggerDownload(
      `slippagelens-${audit.wallet.slice(0, 8)}-${filter}.csv`,
      csv,
      'text/csv;charset=utf-8;',
    );
  };

  const handleExportJson = () => {
    triggerDownload(
      `slippagelens-${audit.wallet.slice(0, 8)}-full.json`,
      JSON.stringify(audit, null, 2),
      'application/json;charset=utf-8;',
    );
  };

  const toggleRow = (swap: AuditedSwap) => {
    const nextId = expandedId === swap.id ? null : swap.id;
    setExpandedId(nextId);

    if (nextId !== swap.id) return;
    const lookupKey = `${swap.baseToken.address}:${swap.poolAddress}`;
    if (crossPoolState[lookupKey]) return;

    setCrossPoolState((prev) => ({
      ...prev,
      [lookupKey]: { loading: true },
    }));

    const qs = new URLSearchParams({
      token: swap.baseToken.address,
      currentPool: swap.poolAddress,
    });
    if (swap.poolReserveUsd !== null) {
      qs.set('currentReserveUsd', String(swap.poolReserveUsd));
    }

    void fetch(`/api/pools?${qs.toString()}`)
      .then(async (res) => {
        const body = (await res.json()) as CrossPoolComparison | { error?: string };
        if (!res.ok || !('pools' in body)) {
          throw new Error(
            'error' in body && body.error
              ? body.error
              : `Pool lookup failed (${res.status})`,
          );
        }
        setCrossPoolState((prev) => ({
          ...prev,
          [lookupKey]: { loading: false, data: body },
        }));
      })
      .catch((err: unknown) => {
        setCrossPoolState((prev) => ({
          ...prev,
          [lookupKey]: {
            loading: false,
            error: err instanceof Error ? err.message : 'Pool lookup failed',
          },
        }));
      });
  };

  return (
    <section
      aria-label="Audited swap table"
      className="rounded-xl border border-[#1f2937] bg-[#0f141b]"
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f2937] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-1 text-sm font-semibold text-[#eef2f6]">
            Audited Swaps
          </h2>
          <span className="mr-2 hidden text-[11px] text-[#64748b] md:inline">
            Click any row to inspect benchmark provenance
          </span>
          {(
            [
              ['all', `All (${audit.swaps.length})`],
              ['high_risk', `High Risk (${audit.summary.highRiskFillCount})`],
              [
                'multi_hop',
                `Multi-Hop (${audit.swaps.filter((s) => s.txLegCount > 1).length})`,
              ],
              ['low_liq', `Low Liq (${audit.summary.lowLiquidityFillCount})`],
            ] as Array<[FilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                filter === key
                  ? 'border-[#3b82f6]/50 bg-[#1e293b] text-[#eef2f6]'
                  : 'border-[#1f2937] bg-[#0b0f14] text-[#94a3b8] hover:border-[#2d3b4e] hover:text-[#eef2f6]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2d3b4e] bg-[#141b24] px-2.5 py-1 text-xs font-medium text-[#cbd5e1] transition hover:border-[#475569] hover:text-white"
            title="Export currently filtered table rows as CSV"
          >
            <Download className="h-3.5 w-3.5" />
            CSV ({filteredSwaps.length})
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#2d3b4e] bg-[#141b24] px-2.5 py-1 text-xs font-medium text-[#cbd5e1] transition hover:border-[#475569] hover:text-white"
            title="Export complete audit payload (summary + all rows) as JSON"
          >
            <Download className="h-3.5 w-3.5" />
            JSON (All {audit.swaps.length})
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 bg-[#0b0f14]">
            <tr className="border-b border-[#1f2937] text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
              <th className="px-4 py-2.5">Time (UTC)</th>
              <th className="px-3 py-2.5">Pair / Pool</th>
              <th className="px-3 py-2.5">Side &amp; Size</th>
              <th className="px-3 py-2.5">Fill vs. Benchmark</th>
              <th className="px-3 py-2.5 text-right">Slippage</th>
              <th className="px-3 py-2.5 text-right">Hidden Cost</th>
              <th className="px-3 py-2.5">Risk Flags</th>
              <th className="px-4 py-2.5 text-right">Tx</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#18202c]">
            {filteredSwaps.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-8 text-center text-xs text-[#64748b]"
                >
                  No swaps match the active filter.
                </td>
              </tr>
            ) : (
              filteredSwaps.map((swap) => {
                const isExpanded = expandedId === swap.id;
                const bps = swap.slippageBps;
                const bpsColor =
                  bps === null || swap.isStaleBenchmark || !swap.decimalCheckPassed
                    ? 'text-[#64748b]'
                    : bps > 500
                      ? 'text-rose-400 font-semibold'
                      : bps > 200
                        ? 'text-orange-400 font-semibold'
                        : bps > 50
                          ? 'text-amber-300'
                          : bps < -10
                            ? 'text-emerald-400'
                            : 'text-[#cbd5e1]';

                return (
                  <React.Fragment key={swap.id}>
                    <tr
                      onClick={() => toggleRow(swap)}
                      className={`cursor-pointer transition ${
                        isExpanded ? 'bg-[#141c27]' : 'hover:bg-[#131a23]/80'
                      }`}
                    >
                      {/* Time + Benchmark Timeframe */}
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[#cbd5e1] tabular-nums">
                        <div className="flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-sky-400" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-[#475569]" />
                          )}
                          <span>{formatUtcTimestamp(swap.timestampIso)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 pl-5 text-[10px] text-[#64748b]">
                          <span
                            className={`rounded px-1 py-0.5 font-mono ${
                              swap.isStaleBenchmark
                                ? 'bg-yellow-500/15 text-yellow-300'
                                : swap.benchmarkTimeframe === '1s'
                                  ? 'bg-emerald-500/10 text-emerald-400'
                                  : swap.benchmarkTimeframe === '1m'
                                    ? 'bg-amber-500/10 text-amber-300'
                                    : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {swap.benchmarkTimeframe ?? 'n/a'}
                          </span>
                          {swap.txLegCount > 1 && (
                            <span className="text-sky-400">
                              leg {swap.txLegIndex}/{swap.txLegCount}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Pair / Pool */}
                      <td className="px-3 py-3">
                        <div className="font-medium text-[#eef2f6]">
                          {swap.poolName}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-[#64748b]">
                          <span>{swap.dex}</span>
                          <span>·</span>
                          <span
                            className="tabular-nums"
                            title="Current pool reserve reported by CoinGecko (not historical trade-time liquidity)"
                          >
                            Liq: {formatReserveLabel(swap.poolReserveUsd)}
                          </span>
                        </div>
                      </td>

                      {/* Side & Size */}
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              swap.side === 'buy'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {swap.side}
                          </span>
                          <span className="font-mono text-xs font-medium text-[#eef2f6]">
                            {formatUsd(swap.volumeUsd)}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#64748b]">
                          {formatTokenAmount(swap.baseToken.amount)} {swap.baseToken.symbol} ·{' '}
                          {formatTokenAmount(swap.quoteToken.amount)} {swap.quoteToken.symbol}
                        </div>
                      </td>

                      {/* Fill vs Benchmark */}
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] tabular-nums">
                        <div className="text-[#eef2f6]">
                          Fill: {formatTokenPrice(swap.fillPriceUsd)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#94a3b8]">
                          Bench: {formatTokenPrice(swap.benchmarkPriceUsd)}
                          {swap.benchmarkLagSec !== null && (
                            <span className="ml-1.5 text-[#64748b]">
                              ({swap.benchmarkLagSec === 0 ? '<1s' : `-${swap.benchmarkLagSec}s`})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Slippage */}
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                        <div className={bpsColor}>{formatBps(swap.slippageBps)}</div>
                        <div className="mt-0.5 text-[10px] text-[#64748b]">
                          {formatPctFromBps(swap.slippageBps)}
                        </div>
                      </td>

                      {/* Hidden Cost */}
                      <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                        <div
                          className={
                            swap.isStaleBenchmark || !swap.decimalCheckPassed
                              ? 'text-[#64748b]'
                              : (swap.slippageCostUsd ?? 0) > 0.005
                                ? 'text-rose-400'
                                : (swap.slippageCostUsd ?? 0) < -0.005
                                  ? 'text-emerald-400'
                                  : 'text-[#cbd5e1]'
                          }
                        >
                          {formatSignedUsd(swap.slippageCostUsd)}
                        </div>
                        {swap.estimatedFeeDragUsd !== null && (
                          <div className="mt-0.5 text-[10px] text-[#64748b]">
                            fee ~{formatUsd(swap.estimatedFeeDragUsd)}
                          </div>
                        )}
                      </td>

                      {/* Risk Flags */}
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {swap.riskFlags.length === 0 ? (
                            <span className="rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                              NORMAL
                            </span>
                          ) : (
                            swap.riskFlags.map((flag) => {
                              const style = FLAG_STYLES[flag];
                              return (
                                <span
                                  key={flag}
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${style.className}`}
                                >
                                  {style.label}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </td>

                      {/* Solscan link */}
                      <td
                        className="whitespace-nowrap px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={swap.solscanUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-[#2d3b4e] bg-[#141b24] px-2 py-1 font-mono text-[11px] text-sky-400 transition hover:border-sky-500/50 hover:text-sky-300"
                          title={swap.txHash}
                        >
                          {swap.txHash.slice(0, 5)}…
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>

                    {/* Inline Benchmark Provenance Drawer (never clipped by overflow-x-auto) */}
                    {isExpanded && (
                      <tr className="bg-[#0b1017]">
                        <td colSpan={8} className="px-5 py-3.5 text-xs text-[#cbd5e1]">
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                            <div className="rounded-lg border border-[#1f2937] bg-[#0f141b] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
                                Benchmark Provenance
                              </div>
                              <p className="mt-1.5 leading-relaxed text-[#cbd5e1]">
                                {swap.methodologyNote}
                              </p>
                              <div className="mt-2 font-mono text-[11px] text-[#94a3b8] tabular-nums">
                                Fill ratio: {formatQuoteRatio(swap.fillPriceInQuote)}{' '}
                                {swap.quoteToken.symbol}/{swap.baseToken.symbol}
                                <br />
                                Bench ratio: {formatQuoteRatio(swap.benchmarkPriceInQuote)}{' '}
                                {swap.quoteToken.symbol}/{swap.baseToken.symbol}
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#1f2937] bg-[#0f141b] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
                                Counterfactual Cost &amp; Decimals
                              </div>
                              <div className="mt-1.5 space-y-1 font-mono text-[11px] text-[#cbd5e1] tabular-nums">
                                <div>
                                  Formula: base_amount ×{' '}
                                  {swap.side === 'buy'
                                    ? '(fill_usd - bench_usd)'
                                    : '(bench_usd - fill_usd)'}
                                </div>
                                <div>
                                  Decimals: {swap.baseToken.symbol}=
                                  {swap.baseToken.decimals ?? '?'} · {swap.quoteToken.symbol}=
                                  {swap.quoteToken.decimals ?? '?'} (
                                  <span
                                    className={
                                      swap.decimalCheckPassed
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }
                                  >
                                    {swap.decimalCheckPassed ? 'check passed' : 'mismatch >5%'}
                                  </span>
                                  )
                                </div>
                                <div className="text-[#94a3b8]">
                                  Slot: {swap.blockNumber.toLocaleString('en-US')}
                                  {swap.sideCorrected ? ' · side corrected from pool mints' : ''}
                                </div>
                              </div>
                            </div>

                            <div className="rounded-lg border border-[#1f2937] bg-[#0f141b] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
                                Pool Fee &amp; Reserve Note
                              </div>
                              <p className="mt-1.5 leading-relaxed text-[#94a3b8]">
                                {swap.feeNote}
                              </p>
                              <p className="mt-1.5 text-[11px] text-[#64748b]">
                                Displayed liquidity ({formatReserveLabel(swap.poolReserveUsd)})
                                reflects current pool reserves, not historical liquidity at trade
                                execution.
                              </p>
                            </div>
                          </div>

                          {/* On-demand Cross-Pool Solana Liquidity Check */}
                          {(() => {
                            const lookupKey = `${swap.baseToken.address}:${swap.poolAddress}`;
                            const entry = crossPoolState[lookupKey];
                            return (
                              <div className="mt-3 rounded-lg border border-[#1f2937] bg-[#0f141b] p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748b]">
                                    <Layers className="h-3.5 w-3.5 text-sky-400" />
                                    Cross-Pool Solana Liquidity ({swap.baseToken.symbol})
                                  </div>
                                  <span className="font-mono text-[10px] text-[#64748b]">
                                    Current CoinGecko indexed pools
                                  </span>
                                </div>

                                {entry?.loading && (
                                  <p className="mt-1.5 text-[11px] text-[#94a3b8]">
                                    Checking alternative Solana pools via CoinGecko API…
                                  </p>
                                )}

                                {entry?.error && (
                                  <p className="mt-1.5 text-[11px] text-amber-300">
                                    {entry.error}
                                  </p>
                                )}

                                {entry?.data && (
                                  <div className="mt-1.5 space-y-2">
                                    <p
                                      className={`text-xs ${
                                        entry.data.verdict === 'deeper_pool_available'
                                          ? 'text-amber-300'
                                          : 'text-[#cbd5e1]'
                                      }`}
                                    >
                                      {entry.data.summary}
                                    </p>
                                    {entry.data.pools.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px] tabular-nums">
                                        {entry.data.pools.slice(0, 4).map((p) => {
                                          const isCurrent = p.address === swap.poolAddress;
                                          return (
                                            <span
                                              key={p.address}
                                              className={`rounded border px-2 py-1 ${
                                                isCurrent
                                                  ? 'border-sky-500/45 bg-sky-500/10 text-sky-200'
                                                  : 'border-[#1f2937] bg-[#0b0f14] text-[#94a3b8]'
                                              }`}
                                            >
                                              {p.dex} · {p.name} · Liq {formatUsd(p.reserveInUsd, true)} · 24h {formatUsd(p.volume24hUsd, true)}
                                              {isCurrent ? ' (used)' : ''}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
