import fs from 'node:fs';
import path from 'node:path';
import { auditSolanaWallet } from '../src/lib/audit-service';

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) {
    throw new Error(
      'Missing .env.local. Copy .env.example to .env.local and set COINGECKO_API_KEY.',
    );
  }
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

async function fetchCandidateWallets(): Promise<{
  longTailCandidates: string[];
  liquidCandidates: string[];
}> {
  const apiKey = process.env.COINGECKO_API_KEY!;
  const headers = { 'x-cg-pro-api-key': apiKey, accept: 'application/json' };
  const base = 'https://pro-api.coingecko.com/api/v3';

  const [trendingRes, topPoolsRes] = await Promise.all([
    fetch(`${base}/onchain/networks/solana/trending_pools?page=1`, { headers }),
    fetch(`${base}/onchain/networks/solana/pools?page=1`, { headers }),
  ]);

  const trending = (await trendingRes.json()) as {
    data: Array<{ attributes: { address: string; reserve_in_usd: string; name: string } }>;
  };
  const topPools = (await topPoolsRes.json()) as {
    data: Array<{ attributes: { address: string; reserve_in_usd: string; name: string } }>;
  };

  const lowLiqPools = trending.data
    .filter((p) => Number(p.attributes.reserve_in_usd) < 120_000)
    .slice(0, 3);

  const deepPools = topPools.data
    .filter(
      (p) =>
        Number(p.attributes.reserve_in_usd) > 3_000_000 &&
        /SOL\s*\/\s*USD/i.test(p.attributes.name),
    )
    .slice(0, 2);

  const getTradersFromPools = async (pools: typeof lowLiqPools, minUsd: number) => {
    const wallets = new Set<string>();
    for (const p of pools) {
      const r = await fetch(
        `${base}/onchain/networks/solana/pools/${p.attributes.address}/trades?trade_volume_in_usd_greater_than=${minUsd}`,
        { headers },
      );
      if (!r.ok) continue;
      const json = (await r.json()) as {
        data: Array<{ attributes: { tx_from_address?: string } }>;
      };
      for (const t of json.data ?? []) {
        if (t.attributes.tx_from_address) wallets.add(t.attributes.tx_from_address);
        if (wallets.size >= 6) break;
      }
    }
    return [...wallets];
  };

  const [longTailCandidates, liquidCandidates] = await Promise.all([
    getTradersFromPools(lowLiqPools, 150),
    getTradersFromPools(deepPools, 500),
  ]);

  return { longTailCandidates, liquidCandidates };
}

function assertNoInvalidNumbers(obj: unknown, pathStr = 'root'): void {
  if (typeof obj === 'number') {
    if (!Number.isFinite(obj)) {
      throw new Error(`Invalid non-finite number at ${pathStr}: ${obj}`);
    }
    return;
  }
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => assertNoInvalidNumbers(v, `${pathStr}[${i}]`));
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      assertNoInvalidNumbers(v, `${pathStr}.${k}`);
    }
  }
}

async function main() {
  loadEnvLocal();

  const cliWallets = process.argv.slice(2).filter(Boolean);
  let targets: Array<{ address: string; bucket: string }> = [];

  if (cliWallets.length > 0) {
    targets = cliWallets.map((w) => ({ address: w, bucket: 'cli' }));
  } else {
    console.log('Discovering active Solana DEX wallets (long-tail + deep-pool contrast)...');
    const { longTailCandidates, liquidCandidates } = await fetchCandidateWallets();
    targets = [
      ...longTailCandidates.slice(0, 5).map((w) => ({ address: w, bucket: 'long-tail' })),
      ...liquidCandidates.slice(0, 4).map((w) => ({ address: w, bucket: 'liquid' })),
    ];
  }

  const summaries: Array<Record<string, unknown>> = [];

  for (const target of targets) {
    try {
      const result = await auditSolanaWallet(target.address, { limit: 25, bypassCache: true });
      assertNoInvalidNumbers(result);

      const s = result.summary;
      summaries.push({
        bucket: target.bucket,
        wallet: target.address,
        swaps: s.totalSwapsAudited,
        uniqueTx: s.uniqueTransactions,
        multiHopTx: s.multiHopTransactions,
        volUsd: Number(s.totalAuditedVolumeUsd.toFixed(2)),
        netLossUsd: Number(s.totalHiddenSlippageCostUsd.toFixed(2)),
        adverseUsd: Number(s.totalAdverseSlippageCostUsd.toFixed(2)),
        dragBps: s.effectiveDragBps !== null ? Number(s.effectiveDragBps.toFixed(1)) : null,
        medianBps: s.medianSlippageBps !== null ? Number(s.medianSlippageBps.toFixed(1)) : null,
        vwapBps:
          s.volumeWeightedAvgSlippageBps !== null
            ? Number(s.volumeWeightedAvgSlippageBps.toFixed(1))
            : null,
        highRisk: s.highRiskFillCount,
        severe: s.severeSlippageCount,
        stale: s.staleBenchmarkCount,
        oneSec: s.secondLevelBenchmarkCount,
        oneMin: s.minuteLevelBenchmarkCount,
        apiCalls: result.apiCallCount,
        warnings: result.warnings.length,
      });

      if (cliWallets.length > 0) {
        console.log(`\n=== Detailed top 6 swaps for ${target.address} ===`);
        for (const sw of result.swaps.slice(0, 6)) {
          console.log({
            time: sw.timestampIso,
            pool: sw.poolName,
            dex: sw.dex,
            liq: sw.poolReserveUsd,
            side: sw.side,
            volUsd: Number(sw.volumeUsd.toFixed(2)),
            fillQuote: sw.fillPriceInQuote,
            benchQuote: sw.benchmarkPriceInQuote,
            fillUsd: sw.fillPriceUsd,
            benchUsd: sw.benchmarkPriceUsd,
            tf: sw.benchmarkTimeframe,
            src: sw.benchmarkSource,
            benchTs: sw.benchmarkTimestampIso,
            lagSec: sw.benchmarkLagSec,
            bps: sw.slippageBps !== null ? Number(sw.slippageBps.toFixed(2)) : null,
            costUsd: sw.slippageCostUsd !== null ? Number(sw.slippageCostUsd.toFixed(2)) : null,
            flags: sw.riskFlags,
            solscan: sw.solscanUrl,
          });
        }
      }
    } catch (err) {
      console.error(`Failed wallet ${target.address}:`, err instanceof Error ? err.message : err);
    }
  }

  console.log('\n=== Live Verification Summary (Zero NaNs Verified) ===');
  console.table(summaries);
}

main().catch((err) => {
  console.error('LIVE_VERIFY_FAILED:', err);
  process.exit(1);
});
