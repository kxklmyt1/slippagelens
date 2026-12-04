# SlippageLens

Execution-quality audit tool for Solana DEX swaps, built for the CoinGecko x Superteam Long Tail Hackathon (Trading & Financial Markets track).

- **Live app**: https://slippagelens.netlify.app
- **Demo video**: https://youtu.be/agFUlk2AjKc
- **Repository**: https://github.com/kxklmyt1/slippagelens

Paste any Solana address, connect Phantom or Solflare, or click one of the three live demo wallets. SlippageLens fetches the wallet's recent DEX fills, grades execution quality (A–F), lines each fill up against pre-trade pool candles from CoinGecko, estimates constant-product AMM order splits for thin pools, and checks whether deeper Solana pools exist for the same token.

Market & Onchain Data Powered by [CoinGecko API](https://www.coingecko.com/en/api).

---

## Screenshots

### 1. Long-Tail Rotator: Multi-Hop & High Slippage
![Long-Tail Rotator dashboard overview](./docs/screenshots/dashboard-long-tail.png)

### 2. Auditable Swap Table, Provenance Drawer & Attribution
![Auditable swap table with expanded provenance drawer and CoinGecko attribution](./docs/screenshots/swap-table-provenance.png)

### 3. Thin-Pool Trader: Cumulative Slippage Drag
![Thin-pool trader showing monotonic cumulative slippage cost](./docs/screenshots/thin-pool-drag.png)

### 4. Deep-Pool Contrast: SOL/USDC Execution
![Deep-pool trader showing tight execution across high volume](./docs/screenshots/deep-pool-contrast.png)

---

## Local Setup

Needs Node.js `>= 20`, npm `>= 10`, and a CoinGecko Pro API key on the **Analyst plan or above**.

```bash
git clone https://github.com/kxklmyt1/slippagelens.git
cd slippagelens
npm install
cp .env.example .env.local
```

Set your key in `.env.local`:

```env
COINGECKO_API_KEY=your_pro_analyst_api_key_here
```

Run locally:

```bash
npm run dev
```

Open `http://localhost:3000`.

### Scripts

```bash
npm test               # Vitest unit & regression suite
npm run lint           # ESLint (next/core-web-vitals + typescript)
npx tsc --noEmit       # Strict TypeScript check
npm run check:wallets  # Live check against real Solana wallets (needs .env.local)
npm run build          # Production Next.js build
```

---

## How CoinGecko API is Used

All requests run on the server inside `src/lib/coingecko.ts` and `src/app/api/audit/route.ts` against `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header. The key stays in server env and never ships to the browser.

Endpoints called per audit (`network = solana`):

1. **`GET /onchain/networks/solana/wallets/{address}/trades?per_page=25`**
   Pulls the latest 25 swap legs from the default 7-day window. If fewer than 10 legs come back in 7 days, the backend also queries a 29-day `from`/`to` range and merges by trade `id` so a single recent dust swap cannot trap the view.
2. **`GET /onchain/networks/solana/pools/multi/{addresses}?include=base_token,quote_token,dex`**
   One batched call (up to 50 pools) for current `reserve_in_usd`, `pool_fee_percentage`, DEX ID, and base/quote mints, plus `included[]` token metadata.
3. **`GET /onchain/networks/solana/tokens/multi/{addresses}`**
   Called only for token mints missing symbol or `decimals` after the `pools/multi` include pass.
4. **`GET /onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}`**
   Called with `aggregate=1`, `currency=token`, `token=base`, and `include_empty_intervals=true`. Nearby trades in the same pool are clustered into shared windows. Up to the 8 most recent clusters per pool query `timeframe=second` (`1s`); older overflow clusters and any swap lacking a fresh `1s` prior close (`<= 60s` lag) query `timeframe=minute` (`1m`).
5. **`GET /onchain/networks/solana/tokens/{address}/pools?page=1&sort=h24_volume_usd_desc`**
   Called on demand via `/api/pools` when a user expands a swap row, checking current Solana pool depth across DEXes (Raydium, Orca, Meteora, PumpSwap) to show whether a deeper pool is indexed for that base token.

Quota and runtime protections (500 RPM Analyst tier + Netlify serverless):
- Every upstream call has an 8s timeout and up to 2 jittered retries on `429`/`502`/`503`/`504`.
- Singleflight deduplication merges concurrent requests for the same wallet.
- API responses use `Cache-Control: no-store` so CDN edge caches never collide across query parameters, backed by a 120s server TTL cache (15s on partial warnings; 300s for pool/token metadata and historical candles).
- `?refresh=1` enforces a 30s per-wallet cooldown alongside a 30 req/min per-IP limit.
- Single-pool OHLCV failures degrade locally: affected legs get `INSUFFICIENT_BENCHMARK_DATA` and a visible warning banner instead of breaking the whole audit.

See [`docs/coingecko-endpoints.md`](./docs/coingecko-endpoints.md) for verified endpoint schemas.

---

## How Solana is Used

- **Address validation**: Wallet inputs are validated as Base58 public keys via `@solana/web3.js` (`PublicKey`) before any upstream call runs.
- **Wallet connection**: Users can connect Phantom or Solflare via `@solana/wallet-adapter-react` (isolated client-side with `ssr: false`) to audit their own wallet.
- **Solana execution accounting**:
  - Multi-hop routes sharing a `tx_hash` are flagged `MULTI_HOP_LEG`. Inside a single `tx_hash`, parallel split legs (identical `from -> to` mints) sum together, while sequential hops take `max(step volume)` so routed notional is not double-counted.
  - Cumulative cost sorts deterministically by `timestampSec`, Solana `blockNumber` (slot), `txHash`, `txLegIndex`, and `id` so multiple slots inside the same second stay in order.
  - Every fill links directly to `https://solscan.io/tx/{tx_hash}`.

---

## Methodology & Known Caveats

Slippage bps, counterfactual USD costs, and risk badges are calculated by SlippageLens from CoinGecko data. They are not native CoinGecko fields.

1. **Side and decimal verification**
   `resolveTradeOrientation` matches `from_token_address` and `to_token_address` against the pool's `base_token` and `quote_token` mints rather than relying blindly on `kind`. `verifyDecimalConsistency` checks that `quote_amount * quote_price_usd` agrees with `volume_in_usd` within 5%; rows failing that check are tagged `DECIMAL_MISMATCH` and excluded from KPI aggregates.
2. **Pre-trade benchmark priority**
   Each fill's onchain `quote / base` ratio is compared against `ohlcv(currency=token)` to eliminate external SOL/USD drift between candles. Priority order:
   - `1s prior_interval_close` with lag `<= 60s`
   - `1m prior_interval_close` with lag `<= 600s`
   - Prior close with `600s < lag <= 3600s` (tagged `STALE_BENCHMARK` and excluded from headline KPIs and charts)
   - `execution_interval_open` only if no prior close exists (e.g., first candle of a new pool)
   Lag is measured from the prior candle's close time (`candle_ts + interval_sec`) to the swap timestamp.
3. **Slippage and counterfactual USD cost**
   - Buy base: `slippage_bps = ((fill - bench) / bench) * 10,000`
   - Sell base: `slippage_bps = ((bench - fill) / bench) * 10,000`
   - Counterfactual USD cost: `base_amount * (fill_usd - bench_usd)` on buys, `base_amount * (bench_usd - fill_usd)` on sells. Positive = loss; negative = price improvement.
   - Summary cards report **Net Drag** (`net_cost_usd / eligible_deduped_volume_usd * 10,000`), **Median**, and **Per-Leg VWAP** so multi-hop audits reconcile cleanly.
4. **Dust, outliers, and anomalies**
   Dust legs (`< $5 USD`, `DUST_TRADE`) stay visible in the table and are excluded from Median, High-Risk count, Worst Swap, and the slippage distribution histogram so the histogram `>200 bps` bars always equal the High-Risk card. Extreme fills (`|slippage| > 5,000 bps`, `OUTLIER_SLIPPAGE`), CoinGecko-flagged anomalies (`is_anomalous = true`, `ANOMALOUS_TRADE`), `STALE_BENCHMARK`, and `DECIMAL_MISMATCH` rows are likewise excluded from headline KPIs and charts.
5. **Execution grade and pre-trade order size check**
   - **Execution Grade (A–F)**: Deterministic rubric computed from per-leg VWAP slippage and the share of non-dust fills above 200 bps (`A`: VWAP `<= 25 bps` and `0%` high-risk; `F`: VWAP `> 400 bps`, `> 50%` high-risk, or `>= 25%` severe). Paired with a single factual sentence attributing adverse loss to low-liquidity pools or multi-hop legs.
   - **Pre-Trade Order Size Check**: Uses the constant-product AMM price-impact formula `deltaV / (0.5 * R + deltaV)` from the selected pool's current CoinGecko reserve `R` to estimate single-fill impact, max clip size for a target bps cap (`50 / 100 / 200 bps`), and clip count. This is a constant-product approximation assuming arbitrage refill between clips; concentrated-liquidity (CLMM) curves and live order flow will differ.
6. **Limits of pool-level data**
   - **Fees**: AMM pool fees are baked into the fill ratio. When CoinGecko exposes `pool_fee_percentage`, we show it as an informational breakdown; when `null`, we leave it blank instead of guessing. Base Solana tx fees, priority fees, and Jito tips sit outside the pool swap ratio.
   - **Sub-second ordering**: Multiple swaps inside one ~400ms Solana slot can move the pool before the audited swap lands, so a `1s` prior close is a tight market-impact benchmark rather than a pre-instruction simulation.
   - **Pool liquidity**: `LOW_LIQUIDITY_POOL` fires only when current `reserve_in_usd` is between `$0` and `$50,000`. Migrated/empty pools (`$0`) and missing reserves (`null`) are labeled explicitly as `$0 (migrated/empty)` or `N/A`. Displayed reserves reflect current pool state, not liquidity at the historical block.
