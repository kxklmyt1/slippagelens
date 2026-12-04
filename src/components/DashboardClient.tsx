'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Activity, AlertTriangle, Clock, ExternalLink, Info } from 'lucide-react';
import type { AuditResponse } from '@/lib/types';
import { isSwapEligibleForStats } from '@/lib/execution-math';
import { DEMO_WALLETS } from '@/lib/demo-wallets';
import { formatShortAddress, formatUtcTimestamp } from '@/lib/format';
import { SummaryCards } from './SummaryCards';
import { ExecutionGradeBanner } from './ExecutionGradeBanner';
import { OrderSplitEstimator } from './OrderSplitEstimator';
import { SlippageCharts } from './SlippageCharts';
import { SwapAuditTable } from './SwapAuditTable';
import { Footer } from './Footer';

const WalletBarWithProvider = dynamic(
  async () => {
    const [{ default: SolanaWalletProvider }, { WalletInputBar }] = await Promise.all([
      import('./SolanaWalletProvider'),
      import('./WalletInputBar'),
    ]);

    function WrappedWalletBar(props: React.ComponentProps<typeof WalletInputBar>) {
      return (
        <SolanaWalletProvider>
          <WalletInputBar {...props} />
        </SolanaWalletProvider>
      );
    }
    return WrappedWalletBar;
  },
  {
    ssr: false,
    loading: () => (
      <div className="h-[118px] animate-pulse rounded-xl border border-[#1f2937] bg-[#0f141b]" />
    ),
  },
);

export function DashboardClient() {
  const defaultWallet = DEMO_WALLETS[0].address;
  const [inputValue, setInputValue] = useState(defaultWallet);
  const [activeWallet, setActiveWallet] = useState('');
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runAudit = useCallback(async (wallet: string, refresh = false) => {
    const target = wallet.trim();
    if (!target) return;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setActiveWallet(target);

    try {
      const qs = new URLSearchParams({ wallet: target, limit: '25' });
      if (refresh) qs.set('refresh', '1');

      const res = await fetch(`/api/audit?${qs.toString()}`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });

      const rawText = await res.text();
      let parsed: (AuditResponse | { error?: string }) | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as AuditResponse | { error?: string }) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        const msg =
          parsed && 'error' in parsed && parsed.error
            ? parsed.error
            : `Audit request failed (HTTP ${res.status}).`;
        setAudit(null);
        setError(msg);
        return;
      }

      if (!parsed || !('swaps' in parsed)) {
        setAudit(null);
        setError('Unexpected response format from /api/audit.');
        return;
      }

      setAudit(parsed);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setAudit(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Network error while reaching /api/audit.',
      );
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void runAudit(defaultWallet, false);
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [defaultWallet, runAudit]);

  const excludedFromCharts = audit
    ? audit.swaps.filter((s) => !isSwapEligibleForStats(s)).length
    : 0;

  return (
    <div className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Header (SSR-safe) */}
      <header className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2d3b4e] bg-[#141b24] text-sky-400">
              <Activity className="h-4 w-4" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[#eef2f6]">
              SlippageLens
            </h1>
            <span className="rounded border border-[#2d3b4e] bg-[#141b24] px-2 py-0.5 font-mono text-[10px] uppercase text-[#94a3b8]">
              Solana DEX Execution Audit
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#94a3b8]">
            Compares recent Solana swaps against pre-trade 1s/1m pool candles to measure
            slippage (bps &amp; USD) and flag thin-pool or multi-hop legs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#8dc63f]/35 bg-[#8dc63f]/10 px-2.5 py-1 text-[11px] font-medium text-[#b5e46c] transition hover:border-[#8dc63f]/65"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#8dc63f]" />
            Powered by CoinGecko API
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </header>

      {/* Search / Connect / Demo Selector (Client-only wallet boundary) */}
      <WalletBarWithProvider
        inputValue={inputValue}
        activeWallet={activeWallet}
        loading={loading}
        onInputChange={setInputValue}
        onSubmitWallet={runAudit}
      />

      {/* Active Audit Telemetry Bar */}
      {audit && !error && audit.wallet === activeWallet && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#94a3b8]">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span className="text-[#64748b]">Wallet:</span>
            <a
              href={`https://solscan.io/account/${audit.wallet}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#eef2f6] hover:text-sky-400"
            >
              {formatShortAddress(audit.wallet, 6, 6)}
              <ExternalLink className="h-3 w-3 text-[#64748b]" />
            </a>
            <span className="text-[#334155]">|</span>
            <span>Window: {audit.queryWindow}</span>
            <span className="text-[#334155]">|</span>
            <span>
              Benchmarks: {audit.summary.secondLevelBenchmarkCount}×1s,{' '}
              {audit.summary.minuteLevelBenchmarkCount}×1m
            </span>
          </div>

          <div className="flex items-center gap-2 font-mono text-[#64748b] tabular-nums">
            <Clock className="h-3 w-3" />
            <span>{formatUtcTimestamp(audit.auditedAtIso)} UTC</span>
            <span className="rounded border border-[#1f2937] bg-[#0f141b] px-1.5 py-0.5 text-[10px] text-[#94a3b8]">
              {audit.cached ? 'Cached' : `${audit.apiCallCount} CoinGecko calls`}
            </span>
          </div>
        </div>
      )}

      {/* Non-blocking Partial Warnings */}
      {audit && !error && audit.warnings.length > 0 && (
        <div
          role="status"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-0.5">
            {audit.warnings.map((w, i) => (
              <div key={i}>{w}</div>
            ))}
          </div>
        </div>
      )}

      {/* Error State (Clears stale wallet data) */}
      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <div className="font-semibold text-rose-100">Audit Failed</div>
            <p className="mt-0.5 text-rose-200/90">{error}</p>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !audit && (
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-[#1f2937] bg-[#0f141b]"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-72 animate-pulse rounded-xl border border-[#1f2937] bg-[#0f141b]" />
            <div className="h-72 animate-pulse rounded-xl border border-[#1f2937] bg-[#0f141b]" />
          </div>
        </div>
      )}

      {/* Main Results */}
      {audit && !error && (
        <main
          className={`mt-4 space-y-4 transition-opacity ${loading ? 'opacity-60' : 'opacity-100'}`}
        >
          {audit.swaps.length === 0 ? (
            <div className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-8 text-center">
              <div className="text-sm font-medium text-[#eef2f6]">
                No Solana DEX swaps found in the last {audit.queryWindow}
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                This wallet has no indexed pool swaps on CoinGecko within the queried window.
                Try another Solana address or one of the live demo wallets above.
              </p>
            </div>
          ) : (
            <>
              <ExecutionGradeBanner grade={audit.summary.executionGrade} />
              <SummaryCards
                summary={audit.summary}
                queryWindow={audit.queryWindow}
              />
              <SlippageCharts
                swaps={audit.swaps}
                excludedCount={excludedFromCharts}
              />
              <OrderSplitEstimator key={`split-${audit.wallet}`} swaps={audit.swaps} />
              <SwapAuditTable key={audit.wallet} audit={audit} />
            </>
          )}
        </main>
      )}

      <Footer disclaimer={audit?.methodology.disclaimer} />
    </div>
  );
}
