# SlippageLens — 2-Minute Demo Recording Guide

Target length: **1:50 – 2:00**
Browser setup: `1440x900` desktop window at `http://localhost:3000`.

---

### 0:00 – 0:20 | Intro (Default View: Long-Tail Rotator)
**On screen**: Page loaded on `Long-Tail Rotator` (`Hg6xLW...jQcpeJ`).

**Voiceover**:
> "DEX UIs show you an estimated quote before you swap, and Solscan shows raw transfers afterward. Neither tells you how much you actually lost compared to the pool price one second before your fill landed.
>
> This is SlippageLens. Paste any Solana wallet, connect Phantom or Solflare, or click one of these live wallets to audit its last 25 swaps against pre-trade 1-second and 1-minute CoinGecko candles."

---

### 0:20 – 0:50 | Multi-Hop Volume & Slippage Reconciliation
**Clicks**:
1. Point to `Total Audited Volume` (`$2,393.04`, `14 txs`, `8 multi-hop deduped`).
2. Point to `Hidden Slippage Cost` (`+$133.21`, `+556.7 bps drag`) and `Median / Per-Leg VWAP` (`+87.4 bps` / `+376.1 bps`).
3. Hover over the `Cumulative Slippage Cost` curve and the `Slippage Distribution` bars (`4 + 4 = 8` high-risk non-dust fills).

**Voiceover**:
> "On this meme rotator wallet, 25 swap legs collapse into 14 unique Solana transactions after deduplicating 8 multi-hop routes. Audited volume is $2,393, and counterfactual slippage cost is $133.
>
> Multi-hop routes cross more than one pool on the same principal, so we show both rates side by side: 557 bps net drag on deduplicated volume, 376 bps per-leg VWAP, and an 87 bps median. Dust fills under $5 stay visible in the table without skewing the High-Risk count or histogram."

---

### 0:50 – 1:25 | Row Provenance Drawer & Solscan Check
**Clicks**:
1. Scroll to **Audited Swaps** and click **`High Risk (8)`**.
2. Click a `SEVERE >500` row (for example `Cutebob / SOL` buy at `+831.0 bps` / `+$28.36`) to open the inline **Benchmark Provenance** drawer.
3. Point to the quote/base ratios, candle timestamp, counterfactual formula, Solscan link, and CSV/JSON export buttons.

**Voiceover**:
> "Click any row to open its benchmark provenance. We match each swap's token mints against the pool's base and quote addresses so buy and sell signs never depend on a raw flag. We compare the onchain quote-to-base ratio against the prior completed candle's close, using 1-second data whenever lag is under a minute and falling back to 1-minute candles otherwise.
>
> USD cost uses exact counterfactual math, base amount times fill minus benchmark, so large long-tail fills stay accurate instead of picking up linear distortion. Every row links straight to Solscan and exports to CSV or JSON."

---

### 1:25 – 1:50 | Thin Pool vs. Deep Pool Contrast
**Clicks**:
1. Scroll back up and click **`Thin-Pool Trader`** (`836MiU...1RfQ2n`). Pause 3 seconds (`$10,096` vol, `+$530.96` cost, `+525.9 bps drag`, `17 / 23` high-risk non-dust fills, `11×1s / 14×1m`).
2. Click **`Deep-Pool Contrast`** (`7dr5Lh...mkkeEy`). Pause 3 seconds (`$48,650` vol, `+$21.80` cost, `+3.3 bps` median, `0 / 25` high-risk fills, `25×1s`).

**Voiceover**:
> "Switch to Thin-Pool Trader and the table filter resets automatically. On $10,096 of low-liquidity volume, this wallet lost $531 to slippage across 17 fills over 200 bps, matching the orange and red bars in the histogram.
>
> Now click Deep-Pool Contrast: nearly five times the volume at $48,650 on Orca SOL/USDC, yet only $21.80 in slippage, 3.3 bps median, and zero high-risk fills."

---

### 1:50 – 2:00 | Wrap-Up
**Clicks**: Scroll briefly to the footer showing `Data by CoinGecko API` and the independent calculation disclaimer.

**Voiceover**:
> "All CoinGecko Pro calls run server-side with batched pool metadata, clustered OHLCV windows, and TTL caching. Thanks for watching."
