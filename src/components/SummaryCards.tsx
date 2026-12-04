'use client';

import React from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import type { AuditSummary } from '@/lib/types';
import { formatBps, formatSignedUsd, formatUsd } from '@/lib/format';

interface SummaryCardsProps {
  summary: AuditSummary;
  queryWindow: '7d' | '30d';
}

export function SummaryCards({ summary, queryWindow }: SummaryCardsProps) {
  const netCostPositive = summary.totalHiddenSlippageCostUsd > 0.005;
  const netCostNegative = summary.totalHiddenSlippageCostUsd < -0.005;

  const excludedNotes: string[] = [];
  if (summary.dustTradeCount > 0) excludedNotes.push(`${summary.dustTradeCount} dust`);
  if (summary.outlierCount > 0) excludedNotes.push(`${summary.outlierCount} outlier`);
  if (summary.staleBenchmarkCount > 0) excludedNotes.push(`${summary.staleBenchmarkCount} stale`);
  if (summary.decimalMismatchCount > 0) excludedNotes.push(`${summary.decimalMismatchCount} dec-err`);

  return (
    <section
      aria-label="Execution risk summary"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
    >
      {/* 1. Total Audited Volume */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="flex items-center justify-between text-xs font-medium text-[#94a3b8]">
          <span>Total Audited Volume</span>
          <span className="rounded bg-[#141b24] px-1.5 py-0.5 font-mono text-[10px] text-[#94a3b8]">
            {queryWindow}
          </span>
        </div>
        <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#eef2f6] tabular-nums">
          {formatUsd(summary.totalAuditedVolumeUsd)}
        </div>
        <div className="mt-1.5 text-xs text-[#64748b] tabular-nums">
          {summary.totalSwapsAudited} legs · {summary.uniqueTransactions} txs
          {summary.multiHopTransactions > 0
            ? ` (${summary.multiHopTransactions} multi-hop deduped)`
            : ''}
        </div>
      </div>

      {/* 2. Total Hidden Slippage Cost + Effective Drag */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#94a3b8]">
          <span className="truncate">Hidden Slippage Cost</span>
          {summary.effectiveDragBps !== null && (
            <span
              className="shrink-0 whitespace-nowrap font-mono text-[10px] text-[#94a3b8] tabular-nums"
              title="Net counterfactual slippage divided by deduplicated benchmarked volume"
            >
              {formatBps(summary.effectiveDragBps)} drag
            </span>
          )}
        </div>
        <div
          className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
            netCostPositive
              ? 'text-rose-400'
              : netCostNegative
                ? 'text-emerald-400'
                : 'text-[#eef2f6]'
          }`}
        >
          {formatSignedUsd(summary.totalHiddenSlippageCostUsd)}
        </div>
        <div className="mt-1.5 text-xs text-[#64748b] tabular-nums">
          Gross adverse: {formatUsd(summary.totalAdverseSlippageCostUsd)}
          {summary.poolsWithFeeMetadata > 0
            ? ` · Known fees: ${formatUsd(summary.totalKnownPoolFeeUsd)}`
            : ''}
        </div>
      </div>

      {/* 3. Median & Per-Leg VWAP Slippage */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="text-xs font-medium text-[#94a3b8]">
          Median / Per-Leg VWAP
        </div>
        <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
          <span
            className={`text-2xl font-semibold tracking-tight ${
              (summary.medianSlippageBps ?? 0) > 200
                ? 'text-rose-400'
                : (summary.medianSlippageBps ?? 0) > 50
                  ? 'text-amber-400'
                  : (summary.medianSlippageBps ?? 0) < -10
                    ? 'text-emerald-400'
                    : 'text-[#eef2f6]'
            }`}
          >
            {formatBps(summary.medianSlippageBps)}
          </span>
        </div>
        <div className="mt-1.5 text-xs text-[#64748b] tabular-nums">
          Per-leg VWAP:{' '}
          <span className="font-mono text-[#cbd5e1]">
            {formatBps(summary.volumeWeightedAvgSlippageBps)}
          </span>
          {excludedNotes.length > 0 ? ` · ${excludedNotes.join(', ')}` : ''}
        </div>
      </div>

      {/* 4. Worst Single Swap Loss */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="flex items-center justify-between text-xs font-medium text-[#94a3b8]">
          <span>Worst Single Swap Loss</span>
          {summary.worstSwap && (
            <a
              href={summary.worstSwap.solscanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
              title="Verify worst fill on Solscan"
            >
              Solscan
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        {summary.worstSwap ? (
          <>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-rose-400 tabular-nums">
              +{formatUsd(summary.worstSwap.slippageCostUsd)}
            </div>
            <div className="mt-1.5 truncate text-xs text-[#64748b] tabular-nums">
              <span className="uppercase text-[#cbd5e1]">{summary.worstSwap.side}</span>{' '}
              {summary.worstSwap.poolName} ({formatBps(summary.worstSwap.slippageBps)})
            </div>
          </>
        ) : (
          <>
            <div className="mt-2 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
              $0.00
            </div>
            <div className="mt-1.5 text-xs text-[#64748b]">
              No non-dust net-loss fills
            </div>
          </>
        )}
      </div>

      {/* 5. High-Risk Fills */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="flex items-center justify-between text-xs font-medium text-[#94a3b8]">
          <span>High-Risk Fills (&gt;200 bps)</span>
          <ShieldAlert
            className={`h-3.5 w-3.5 ${
              summary.highRiskFillCount > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          />
        </div>
        <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
          <span
            className={`text-2xl font-semibold tracking-tight ${
              summary.highRiskFillCount > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {summary.highRiskFillCount}
          </span>
          <span className="whitespace-nowrap text-xs text-[#64748b]">
            / {summary.nonDustEligibleCount} non-dust
          </span>
        </div>
        <div className="mt-1.5 text-xs text-[#64748b] tabular-nums">
          {summary.severeSlippageCount} severe (&gt;500) · {summary.lowLiquidityFillCount}{' '}
          low-liq · {summary.secondLevelBenchmarkCount}×1s /{' '}
          {summary.minuteLevelBenchmarkCount}×1m
        </div>
      </div>
    </section>
  );
}
