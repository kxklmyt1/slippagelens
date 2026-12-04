'use client';

import React from 'react';
import type { ExecutionGrade, ExecutionGradeLetter } from '@/lib/types';

interface ExecutionGradeBannerProps {
  grade: ExecutionGrade;
}

const GRADE_STYLES: Record<
  ExecutionGradeLetter,
  { badge: string; border: string; label: string }
> = {
  A: {
    badge: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300',
    border: 'border-emerald-500/25',
    label: 'text-emerald-300',
  },
  B: {
    badge: 'border-sky-500/45 bg-sky-500/15 text-sky-300',
    border: 'border-sky-500/25',
    label: 'text-sky-300',
  },
  C: {
    badge: 'border-yellow-500/45 bg-yellow-500/15 text-yellow-300',
    border: 'border-yellow-500/25',
    label: 'text-yellow-300',
  },
  D: {
    badge: 'border-orange-500/45 bg-orange-500/15 text-orange-300',
    border: 'border-orange-500/25',
    label: 'text-orange-300',
  },
  F: {
    badge: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
    border: 'border-rose-500/25',
    label: 'text-rose-300',
  },
  'N/A': {
    badge: 'border-slate-600 bg-slate-800/70 text-slate-300',
    border: 'border-[#1f2937]',
    label: 'text-slate-300',
  },
};

export function ExecutionGradeBanner({ grade }: ExecutionGradeBannerProps) {
  const style = GRADE_STYLES[grade.letter];

  return (
    <section
      aria-label="Execution quality grade"
      className={`flex flex-col justify-between gap-3 rounded-xl border bg-[#0f141b] px-4 py-3 sm:flex-row sm:items-center ${style.border}`}
    >
      <div className="flex items-center gap-3.5">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border font-mono text-lg font-bold ${style.badge}`}
          title="SlippageLens grade based on per-leg VWAP and >200 bps fill ratio (not a CoinGecko field)"
        >
          {grade.letter}
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#94a3b8]">
              Execution Grade
            </span>
            <span className={`text-xs font-semibold ${style.label}`}>
              {grade.label}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#cbd5e1]">{grade.insight}</p>
        </div>
      </div>

      <span className="shrink-0 font-mono text-[10px] text-[#64748b]">
        Self-computed rubric (VWAP &amp; &gt;200 bps rate)
      </span>
    </section>
  );
}
