'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, ExternalLink, SlidersHorizontal } from 'lucide-react';
import type { AuditedSwap, SwapSide } from '@/lib/types';
import { estimateAmmSplitPlan } from '@/lib/execution-math';
import { buildJupiterExecutionLinks, formatBps, formatUsd } from '@/lib/format';

interface OrderSplitEstimatorProps {
  swaps: AuditedSwap[];
}

interface PoolOption {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number;
  worstSlippageBps: number;
  baseMint: string;
  baseSymbol: string;
  quoteMint: string;
  quoteSymbol: string;
  defaultSide: SwapSide;
}

const TARGET_BPS_OPTIONS = [50, 100, 200] as const;

export function OrderSplitEstimator({ swaps }: OrderSplitEstimatorProps) {
  const poolOptions = useMemo<PoolOption[]>(() => {
    const map = new Map<string, PoolOption>();
    for (const s of swaps) {
      if (s.poolReserveUsd === null || s.poolReserveUsd <= 0) continue;
      const existing = map.get(s.poolAddress);
      const bps = s.slippageBps ?? 0;
      if (!existing) {
        map.set(s.poolAddress, {
          address: s.poolAddress,
          name: s.poolName,
          dex: s.dex,
          reserveUsd: s.poolReserveUsd,
          worstSlippageBps: bps,
          baseMint: s.baseToken.address,
          baseSymbol: s.baseToken.symbol,
          quoteMint: s.quoteToken.address,
          quoteSymbol: s.quoteToken.symbol,
          defaultSide: s.side,
        });
      } else if (bps > existing.worstSlippageBps) {
        existing.worstSlippageBps = bps;
        existing.defaultSide = s.side;
      }
    }
    // Sort by worst observed slippage descending so the most impacted pool is preselected
    return [...map.values()].sort((a, b) => b.worstSlippageBps - a.worstSlippageBps);
  }, [swaps]);

  const [selectedPoolAddr, setSelectedPoolAddr] = useState<string>(
    () => poolOptions[0]?.address ?? '',
  );
  const [directionOverride, setDirectionOverride] = useState<SwapSide | null>(null);
  const [orderSizeInput, setOrderSizeInput] = useState<string>('1000');
  const [targetBps, setTargetBps] = useState<number>(100);

  const activePool =
    poolOptions.find((p) => p.address === selectedPoolAddr) ?? poolOptions[0] ?? null;

  const activeSide: SwapSide = directionOverride ?? activePool?.defaultSide ?? 'buy';

  const plannedOrderUsd = Number(orderSizeInput);
  const estimate = useMemo(() => {
    if (!activePool || !Number.isFinite(plannedOrderUsd) || plannedOrderUsd <= 0) {
      return null;
    }
    return estimateAmmSplitPlan(activePool.reserveUsd, plannedOrderUsd, targetBps);
  }, [activePool, plannedOrderUsd, targetBps]);

  const handoffPair = useMemo(() => {
    if (!activePool) return null;
    const isBuy = activeSide === 'buy';
    const inputMint = isBuy ? activePool.quoteMint : activePool.baseMint;
    const outputMint = isBuy ? activePool.baseMint : activePool.quoteMint;
    const inputSymbol = isBuy ? activePool.quoteSymbol : activePool.baseSymbol;
    const outputSymbol = isBuy ? activePool.baseSymbol : activePool.quoteSymbol;
    const links = buildJupiterExecutionLinks(inputMint, outputMint);
    if (!links) return null;
    return { inputSymbol, outputSymbol, links };
  }, [activePool, activeSide]);

  if (!activePool) return null;

  return (
    <section
      aria-label="Pre-trade AMM order split estimator"
      className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4"
    >
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-sky-400" />
          <div>
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              Pre-Trade Order Size Check
            </h2>
            <p className="text-[11px] text-[#64748b]">
              Constant-product (x·y=k) impact estimate from current CoinGecko pool reserve.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Select audited pool"
            value={activePool.address}
            onChange={(e) => {
              setSelectedPoolAddr(e.target.value);
              setDirectionOverride(null);
            }}
            className="h-8 rounded-md border border-[#2d3b4e] bg-[#090c10] px-2.5 font-mono text-xs text-[#eef2f6] focus:border-sky-500/70 focus:outline-none"
          >
            {poolOptions.map((p) => (
              <option key={p.address} value={p.address}>
                {p.name} ({p.dex} · {formatUsd(p.reserveUsd, true)})
              </option>
            ))}
          </select>

          <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#2d3b4e] bg-[#090c10] px-2.5">
            <span className="text-[11px] text-[#64748b]">Size $</span>
            <input
              type="number"
              min={10}
              max={10000000}
              step={100}
              value={orderSizeInput}
              onChange={(e) => setOrderSizeInput(e.target.value)}
              aria-label="Planned order size in USD"
              className="w-20 bg-transparent font-mono text-xs text-[#eef2f6] focus:outline-none tabular-nums"
            />
          </label>

          <div className="inline-flex items-center gap-1 rounded-md border border-[#1f2937] bg-[#0b0f14] p-0.5">
            {TARGET_BPS_OPTIONS.map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => setTargetBps(cap)}
                className={`rounded px-2 py-1 font-mono text-[11px] transition ${
                  targetBps === cap
                    ? 'bg-[#1e293b] text-[#eef2f6]'
                    : 'text-[#94a3b8] hover:text-[#eef2f6]'
                }`}
              >
                ≤{cap} bps
              </button>
            ))}
          </div>
        </div>
      </div>

      {estimate && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#18202c] pt-3 sm:grid-cols-4">
          <div className="rounded-lg border border-[#18202c] bg-[#0b0f14] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
              Single-Fill Impact
            </div>
            <div
              className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                estimate.singleSwapImpactBps > 200
                  ? 'text-rose-400'
                  : estimate.singleSwapImpactBps > targetBps
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {formatBps(estimate.singleSwapImpactBps)}
            </div>
            <div className="text-[10px] text-[#64748b] tabular-nums">
              ~{formatUsd(estimate.singleSwapEstCostUsd)} impact
            </div>
          </div>

          <div className="rounded-lg border border-[#18202c] bg-[#0b0f14] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
              Max Clip (≤{targetBps} bps)
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-[#eef2f6] tabular-nums">
              {formatUsd(estimate.maxClipUsd)}
            </div>
            <div className="text-[10px] text-[#64748b] tabular-nums">
              Pool reserve: {formatUsd(activePool.reserveUsd, true)}
            </div>
          </div>

          <div className="rounded-lg border border-[#18202c] bg-[#0b0f14] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
              Suggested Split
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-sky-300 tabular-nums">
              {estimate.recommendedClips === 1
                ? '1 clip (no split needed)'
                : `${estimate.recommendedClips} × ${formatUsd(estimate.clipSizeUsd)}`}
            </div>
            <div className="text-[10px] text-[#64748b] tabular-nums">
              Per-clip: {formatBps(estimate.perClipImpactBps)}
            </div>
          </div>

          <div className="rounded-lg border border-[#18202c] bg-[#0b0f14] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[#64748b]">
              Impact Reduction
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
              {estimate.estimatedSavedBps > 0.1
                ? `-${estimate.estimatedSavedBps.toFixed(1)} bps`
                : '0.0 bps'}
            </div>
            <div className="text-[10px] text-[#64748b]">
              {estimate.tooThinWarning
                ? 'Pool too thin; consider smaller size'
                : 'Assumes arb refill between clips'}
            </div>
          </div>
        </div>
      )}

      {estimate && handoffPair && (
        <div className="mt-3 flex flex-col justify-between gap-2.5 border-t border-[#18202c] pt-3 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94a3b8]">
            <button
              type="button"
              onClick={() =>
                setDirectionOverride(activeSide === 'buy' ? 'sell' : 'buy')
              }
              title="Flip swap direction for Jupiter execution links"
              className="inline-flex items-center gap-1 rounded border border-[#2d3b4e] bg-[#090c10] px-2 py-0.5 font-mono text-[11px] text-[#eef2f6] transition hover:border-sky-500/50 hover:text-sky-300"
            >
              <span>
                {handoffPair.inputSymbol} → {handoffPair.outputSymbol}
              </span>
              <ArrowLeftRight className="h-3 w-3 text-[#64748b]" />
            </button>
            <span>
              {estimate.recommendedClips > 1
                ? `Split into ${estimate.recommendedClips} × ${formatUsd(estimate.clipSizeUsd)} on Jupiter Recurring (DCA), or compare multi-pool routing.`
                : `Size fits within ≤${targetBps} bps on this pool; compare live multi-pool routing on Jupiter.`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={handoffPair.links.recurringUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition ${
                estimate.recommendedClips > 1
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                  : 'border-[#2d3b4e] bg-[#0b0f14] text-[#cbd5e1] hover:border-[#475569] hover:text-[#eef2f6]'
              }`}
            >
              <span>
                {estimate.recommendedClips > 1 ? 'Split via Jupiter DCA' : 'Jupiter DCA'}
              </span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <a
              href={handoffPair.links.limitUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2d3b4e] bg-[#0b0f14] px-2.5 py-1 font-medium text-[#cbd5e1] transition hover:border-[#475569] hover:text-[#eef2f6]"
            >
              <span>Limit Order</span>
              <ExternalLink className="h-3 w-3" />
            </a>

            <a
              href={handoffPair.links.swapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition ${
                estimate.recommendedClips === 1
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                  : 'border-[#2d3b4e] bg-[#0b0f14] text-[#cbd5e1] hover:border-[#475569] hover:text-[#eef2f6]'
              }`}
            >
              <span>Compare on Jupiter Swap</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
