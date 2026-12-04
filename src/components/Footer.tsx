'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';

interface FooterProps {
  disclaimer?: string;
}

export function Footer({ disclaimer }: FooterProps) {
  return (
    <footer className="mt-8 rounded-xl border border-[#1f2937] bg-[#0f141b] px-4 py-3.5 text-xs text-[#94a3b8]">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#8dc63f]/40 bg-[#8dc63f]/10 px-2.5 py-1 font-medium text-[#b5e46c] transition hover:border-[#8dc63f]/70 hover:bg-[#8dc63f]/15"
          >
            <span className="h-2 w-2 rounded-full bg-[#8dc63f]" />
            Market &amp; Onchain Data Powered by CoinGecko API
            <ExternalLink className="h-3 w-3" />
          </a>
          <span className="text-[#64748b]">
            Solana DEX trades, cross-pool reserves, token decimals &amp; 1s/1m OHLCV candles.
          </span>
        </div>

        <a
          href="https://solscan.io"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#94a3b8] hover:text-[#eef2f6]"
        >
          Tx verification via Solscan
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <p className="mt-2.5 border-t border-[#18202c] pt-2.5 text-[11px] leading-relaxed text-[#64748b]">
        {disclaimer ??
          'Slippage bps, counterfactual cost estimates, and risk flags are computed by SlippageLens from CoinGecko API data and are not native CoinGecko fields.'}{' '}
        AMM pool fees are embedded inside onchain fill ratios; priority fees and Jito tips paid separately on Solana are outside pool-level swap ratios.
      </p>
    </footer>
  );
}
