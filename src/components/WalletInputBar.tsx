'use client';

import React, { useEffect, useRef } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { RefreshCw, Search, Wallet } from 'lucide-react';
import { DEMO_WALLETS } from '@/lib/demo-wallets';
import { formatShortAddress } from '@/lib/format';

interface WalletInputBarProps {
  inputValue: string;
  activeWallet: string;
  loading: boolean;
  onInputChange: (val: string) => void;
  onSubmitWallet: (wallet: string, refresh?: boolean) => void;
}

export function WalletInputBar({
  inputValue,
  activeWallet,
  loading,
  onInputChange,
  onSubmitWallet,
}: WalletInputBarProps) {
  const { publicKey, connected } = useWallet();
  const lastAutoAuditedRef = useRef<string | null>(null);

  useEffect(() => {
    if (connected && publicKey) {
      const addr = publicKey.toBase58();
      if (lastAutoAuditedRef.current !== addr) {
        lastAutoAuditedRef.current = addr;
        onInputChange(addr);
        onSubmitWallet(addr, false);
      }
    } else {
      lastAutoAuditedRef.current = null;
    }
  }, [connected, publicKey, onInputChange, onSubmitWallet]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || loading) return;
    onSubmitWallet(trimmed, false);
  };

  return (
    <section
      aria-label="Wallet search and demo presets"
      className="rounded-xl border border-[#1f2937] bg-[#0f141b] p-4"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <form onSubmit={handleFormSubmit} className="flex flex-1 gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748b]" />
            <input
              type="text"
              value={inputValue}
              onChange={(e) => onInputChange(e.target.value)}
              placeholder="Paste any Solana wallet address (Base58)..."
              spellCheck={false}
              autoComplete="off"
              aria-label="Solana wallet address"
              className="h-[38px] w-full rounded-lg border border-[#2d3b4e] bg-[#090c10] pr-3 pl-9 font-mono text-xs text-[#eef2f6] placeholder:text-[#64748b] focus:border-sky-500/70 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !inputValue.trim()}
            className="inline-flex h-[38px] shrink-0 items-center justify-center rounded-lg bg-[#2563eb] px-4 text-xs font-semibold text-white transition hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Auditing…' : 'Audit Swaps'}
          </button>

          {activeWallet && (
            <button
              type="button"
              disabled={loading}
              onClick={() => onSubmitWallet(activeWallet, true)}
              title="Bypass server TTL cache and re-fetch live swaps"
              className="inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#2d3b4e] bg-[#141b24] px-3 text-xs font-medium text-[#cbd5e1] transition hover:border-[#475569] hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          )}
        </form>

        <div className="flex shrink-0 items-center gap-2">
          {connected && publicKey && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                const addr = publicKey.toBase58();
                onInputChange(addr);
                onSubmitWallet(addr, false);
              }}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/15"
            >
              <Wallet className="h-3.5 w-3.5" />
              Audit Connected
            </button>
          )}
          <WalletMultiButton />
        </div>
      </div>

      {/* One-click verified demo wallets */}
      <div className="mt-3.5 flex flex-col gap-2 border-t border-[#18202c] pt-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#64748b]">
          Live Demo Wallets
        </span>
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3 lg:max-w-3xl">
          {DEMO_WALLETS.map((demo) => {
            const isSelected = activeWallet === demo.address;
            return (
              <button
                key={demo.address}
                type="button"
                disabled={loading}
                onClick={() => {
                  onInputChange(demo.address);
                  onSubmitWallet(demo.address, false);
                }}
                title={demo.description}
                className={`flex flex-col rounded-lg border px-3 py-2 text-left transition ${
                  isSelected
                    ? 'border-sky-500/60 bg-sky-500/10 text-[#eef2f6]'
                    : 'border-[#1f2937] bg-[#0b0f14] text-[#cbd5e1] hover:border-[#2d3b4e] hover:bg-[#141b24]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{demo.label}</span>
                  <span className="font-mono text-[10px] text-[#64748b]">
                    {formatShortAddress(demo.address, 4, 4)}
                  </span>
                </div>
                <span
                  className={`mt-0.5 text-[11px] ${
                    isSelected ? 'text-sky-300' : 'text-[#94a3b8]'
                  }`}
                >
                  {demo.tag}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
