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

### 0:20 – 0:50 | Execution Grade, Multi-Hop & Reconciliation
**Clicks**:
1. Point to the **Execution Grade `F`** banner (`9 of 22 non-dust fills crossed 200 bps; low-liquidity pools (<$50K) drove 100% of adverse slippage`).
2. Point to `Total Audited Volume` (`$3,397.35`, `15 txs`, `7 multi-hop deduped`), `Hidden Slippage Cost` (`+$221.31`, `+651.4 bps drag`), and `Median / Per-Leg VWAP` (`+87.4 bps` / `+513.4 bps`).
3. Hover over the `Cumulative Slippage Cost` curve and `Slippage Distribution` bars (`4 + 5 = 9` high-risk non-dust fills).

**Voiceover**:
> "Right at the top you get an execution grade—F here—and one line telling you why: low-liquidity pools under $50K drove 100% of the adverse slippage.
>
> Across 25 swap legs and 15 unique Solana transactions after deduplicating 7 multi-hop routes, audited volume is $3,397 and counterfactual slippage cost is $221. Because multi-hop routes cross more than one pool on the same principal, we show both 651 bps net drag on deduped volume and 513 bps per-leg VWAP. Dust trades under $5 stay in the table without skewing the High-Risk count or histogram."

---

### 0:50 – 1:25 | Pre-Trade Sizing, Provenance Drawer & Cross-Pool Check
**Clicks**:
1. Click **`Thin-Pool Trader`** (`836MiU...1RfQ2n`, Grade **`F`**, `$10,096` vol, `+$530.96` cost, `17 / 23` high-risk, `11×1s / 14×1m`).
2. In **Pre-Trade Order Size Check**, enter `$2500` and click `≤100 bps` to show the AMM split estimate (`+1,180 bps` single fill vs `14 × $178.57` clips under `100 bps`).
3. Scroll down and click a `BB84 / SOL` row to open the **Benchmark Provenance** drawer and show **Cross-Pool Solana Liquidity** loaded live from `/api/pools`.

**Voiceover**:
> "Switch to Thin-Pool Trader—also Grade F, losing $531 across $10,096 of volume with a monotonic upward loss curve.
>
> To make this actionable before the next swap, the Pre-Trade Order Size Check uses the pool's current CoinGecko reserve in a constant-product AMM estimate: a $2,500 order in this $37K Raydium pool implies over 1,100 bps of impact, whereas splitting into 14 clips of $179 keeps each fill under 100 bps.
>
> Clicking any row opens its benchmark provenance—quote-to-base fill ratio, prior candle close timestamp, exact counterfactual USD math, Solscan link—plus an on-demand cross-pool check across Solana DEXes confirming this swap already hit the deepest indexed pool."

---

### 1:25 – 1:50 | Deep-Pool Contrast
**Clicks**:
1. Scroll back up and click **`Deep-Pool Contrast`** (`7dr5Lh...mkkeEy`). Pause 3 seconds (Grade **`A`**, `$40,436` vol, `+$13.87` cost, `+1.7 bps` median, `0 / 25` high-risk, `25×1s`).

**Voiceover**:
> "Now click Deep-Pool Contrast: Grade A. Four times the volume at $40,436 on Orca SOL/USDC, yet only $13.87 in slippage, 1.7 bps median, and zero high-risk fills."

---

### 1:50 – 2:00 | Wrap-Up
**Clicks**: Scroll briefly to the footer showing `Market & Onchain Data Powered by CoinGecko API` and the independent calculation disclaimer.

**Voiceover**:
> "All CoinGecko Pro calls run server-side with batched metadata, clustered OHLCV windows, on-demand pool lookups, and TTL caching. Thanks for watching."
