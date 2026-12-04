'use client';

import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AuditedSwap } from '@/lib/types';
import {
  compareSwapsChronological,
  isSwapEligibleForStats,
} from '@/lib/execution-math';
import {
  formatAxisUsd,
  formatBps,
  formatSignedUsd,
  formatUtcTimestamp,
} from '@/lib/format';

interface SlippageChartsProps {
  swaps: AuditedSwap[];
  excludedCount: number;
}

interface CumulativePoint {
  index: number;
  label: string;
  timestampIso: string;
  poolName: string;
  side: string;
  slippageBps: number;
  swapCostUsd: number;
  cumulativeUsd: number;
  timeframe: string;
}

interface BucketDatum {
  bucket: string;
  count: number;
  color: string;
  rangeNote: string;
}

export function SlippageCharts({ swaps, excludedCount }: SlippageChartsProps) {
  const cumulativeData = useMemo<CumulativePoint[]>(() => {
    const chrono = [...swaps]
      .filter(isSwapEligibleForStats)
      .sort(compareSwapsChronological);

    return chrono.map((s, i) => ({
      index: i + 1,
      label: `#${i + 1}`,
      timestampIso: s.timestampIso,
      poolName: s.poolName,
      side: s.side.toUpperCase(),
      slippageBps: Number((s.slippageBps ?? 0).toFixed(1)),
      swapCostUsd: Number((s.slippageCostUsd ?? 0).toFixed(2)),
      cumulativeUsd: Number(s.cumulativeSlippageCostUsd.toFixed(2)),
      timeframe: s.benchmarkTimeframe ?? '—',
    }));
  }, [swaps]);

  const distributionData = useMemo<BucketDatum[]>(() => {
    const counts = {
      improve: 0,
      tight: 0,
      elevated: 0,
      high: 0,
      severe: 0,
    };

    for (const s of swaps) {
      if (!isSwapEligibleForStats(s) || s.isDust) continue;
      const bps = s.slippageBps as number;
      if (bps < -10) counts.improve += 1;
      else if (bps <= 50) counts.tight += 1;
      else if (bps <= 200) counts.elevated += 1;
      else if (bps <= 500) counts.high += 1;
      else counts.severe += 1;
    }

    return [
      { bucket: '< -10', count: counts.improve, color: '#10b981', rangeNote: 'Price improvement' },
      { bucket: '-10..50', count: counts.tight, color: '#38bdf8', rangeNote: 'Tight fill' },
      { bucket: '50..200', count: counts.elevated, color: '#eab308', rangeNote: 'Elevated drag' },
      { bucket: '200..500', count: counts.high, color: '#f97316', rangeNote: 'High slippage' },
      { bucket: '> 500', count: counts.severe, color: '#f43f5e', rangeNote: 'Severe slippage' },
    ];
  }, [swaps]);

  const distExcludedCount = useMemo(
    () => swaps.filter((s) => !isSwapEligibleForStats(s) || s.isDust).length,
    [swaps],
  );

  const latestCumulative =
    cumulativeData.length > 0
      ? cumulativeData[cumulativeData.length - 1].cumulativeUsd
      : 0;
  const strokeColor = latestCumulative >= 0 ? '#f43f5e' : '#10b981';

  return (
    <section
      aria-label="Execution slippage charts"
      className="grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      {/* Chart 1: Cumulative Execution Cost */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              Cumulative Slippage Cost (USD)
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Slot-ordered net counterfactual cost across eligible swaps (positive = loss).
              {excludedCount > 0 ? ` ${excludedCount} excluded (outlier/stale/unbenchmarked).` : ''}
            </p>
          </div>
          <span className="font-mono text-xs text-[#94a3b8] tabular-nums">
            {cumulativeData.length} fills
          </span>
        </div>

        <div className="h-60 w-full">
          {cumulativeData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-[#64748b]">
              No eligible benchmarked swaps for cumulative curve.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={cumulativeData}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="cumCostFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={strokeColor} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={strokeColor} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#64748b"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: '#1f2937' }}
                  minTickGap={22}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={formatAxisUsd}
                  width={56}
                />
                <ReferenceLine y={0} stroke="#334155" strokeDasharray="4 4" />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as CumulativePoint;
                    return (
                      <div className="rounded-lg border border-[#2d3b4e] bg-[#0b0f14] p-2.5 text-xs shadow-xl">
                        <div className="font-mono text-[11px] text-[#94a3b8]">
                          {formatUtcTimestamp(p.timestampIso)} UTC · {p.timeframe}
                        </div>
                        <div className="mt-1 font-medium text-[#eef2f6]">
                          {p.side} {p.poolName}
                        </div>
                        <div className="mt-1 space-y-0.5 font-mono tabular-nums">
                          <div className="text-[#cbd5e1]">
                            Fill slippage: {formatBps(p.slippageBps)} ({formatSignedUsd(p.swapCostUsd)})
                          </div>
                          <div className={p.cumulativeUsd >= 0 ? 'text-rose-400' : 'text-emerald-400'}>
                            Cumulative: {formatSignedUsd(p.cumulativeUsd)}
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeUsd"
                  stroke={strokeColor}
                  strokeWidth={2}
                  fill="url(#cumCostFill)"
                  dot={{ r: 2.5, fill: strokeColor, strokeWidth: 0 }}
                  activeDot={{ r: 4.5, fill: strokeColor }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Chart 2: Slippage Distribution Histogram */}
      <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              Slippage Distribution (bps)
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Non-dust eligible fills per bps bucket (&gt;200 matches High-Risk card).
              {distExcludedCount > 0 ? ` Excludes ${distExcludedCount} dust/outlier/stale.` : ''}
            </p>
          </div>
          <span className="font-mono text-xs text-[#94a3b8]">bps buckets</span>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={distributionData}
              margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="bucket"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: '#1f2937' }}
              />
              <YAxis
                allowDecimals={false}
                stroke="#64748b"
                tick={{ fill: '#64748b', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as BucketDatum;
                  return (
                    <div className="rounded-lg border border-[#2d3b4e] bg-[#0b0f14] p-2.5 text-xs shadow-xl">
                      <div className="font-mono font-medium text-[#eef2f6]">
                        {d.bucket} bps
                      </div>
                      <div className="mt-0.5 text-[#94a3b8]">{d.rangeNote}</div>
                      <div className="mt-1 font-mono text-[#eef2f6] tabular-nums">
                        {d.count} {d.count === 1 ? 'swap' : 'swaps'}
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={48}>
                {distributionData.map((entry) => (
                  <Cell key={entry.bucket} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
