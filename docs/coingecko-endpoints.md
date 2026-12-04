# CoinGecko Pro API v3 Notes (Solana)

Verified live against the CoinGecko Pro API (Analyst plan) on `2026-12-04`:
- Base URL: `https://pro-api.coingecko.com/api/v3`
- Header: `x-cg-pro-api-key` (read server-side from `process.env.COINGECKO_API_KEY`)
- Network ID: `solana`

---

## 1. Health Check
- `GET /ping` -> `200` `{"gecko_says":"(V3) To the Moon!"}`

---

## 2. Wallet DEX Trades
- **Endpoint**: `GET /onchain/networks/solana/wallets/{address}/trades`
- **Plan**: Analyst+
- **Query Params**:
  - `per_page`: `1..300` (frontend requests `limit=25`; API route accepts `1..50`).
  - `from` / `to`: Optional ISO UTC strings (`YYYY-MM-DDTHH:MM`), must be passed together, max 30-day span. Omitting both returns the last 7 days.
  - **Window merge rule**: If the default 7-day call returns fewer than `min(limit, 10)` rows, `fetchWalletTrades` queries an explicit 29-day range and merges/deduplicates by `id`.
- **Verified Fields (`data[i].attributes`)**:
  - `pool_address`, `pool_dex`, `block_number` (Solana slot), `block_timestamp`, `tx_hash`, `tx_from_address`
  - `kind` (`"buy" | "sell"` — verified against `from_token_address` / `to_token_address` vs pool base/quote mints)
  - `from_token_address`, `to_token_address`
  - `from_token_amount`, `to_token_amount` (human-scaled decimal strings)
  - `price_from_in_usd`, `price_to_in_usd`, `price_from_in_currency_token`, `price_to_in_currency_token`
  - `volume_in_usd`, `is_anomalous`
- **Multi-hop & split routes**:
  - Aggregator transactions on Solana frequently emit multiple rows sharing one `tx_hash`.
  - Legs sharing a `tx_hash` get `MULTI_HOP_LEG`. To deduplicate volume without undercounting parallel splits, legs with the same `(fromToken -> toToken)` pair sum first, then `max()` is taken across distinct hop directions.

---

## 3. Batch Pool Metadata (+ Included Tokens)
- **Endpoint**: `GET /onchain/networks/solana/pools/multi/{addresses}?include=base_token,quote_token,dex`
- **Plan**: Analyst+ (up to 50 pools per request)
- **Verified Fields**:
  - `attributes.address`, `attributes.name`, `attributes.reserve_in_usd` (current reserve; can be `"0"` on migrated bonding-curve pools or `null`), `attributes.pool_fee_percentage` (populated on some CLMM pools such as `raydium-clmm`, often `null` on AMM/PumpSwap pools).
  - `relationships.base_token.data.id` / `quote_token.data.id` (`"solana_<mint>"`), `relationships.dex.data.id`.
  - `included[]`: carries `symbol`, `name`, `decimals`, and `image_url` for base and quote tokens.

---

## 4. Fallback Batch Token Metadata
- **Endpoint**: `GET /onchain/networks/solana/tokens/multi/{addresses}`
- **Plan**: Analyst+ (up to 50 tokens per request)
- **Usage**: Called only for mints not already populated with `symbol` and `decimals` from `pools/multi`'s `included[]`.

---

## 5. Pool Historical OHLCV
- **Endpoint**: `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}`
- **Params**:
  - `timeframe`: `"second"` or `"minute"`, `aggregate=1`
  - `before_timestamp`: integer UNIX seconds
  - `limit`: up to `1000`
  - `currency=token`, `token=base`
  - `include_empty_intervals=true` (carries prior close across quiet intervals)
- **Verified Live Behavior**:
  - `timeframe=second` returned `200 OK` across `-1d`, `-3d`, `-7d`, `-14d`, and `-30d` probes on Analyst plan.
  - Candle tuple: `[timestamp_sec, open, high, low, close, volume]`.
  - Because `currency=token` prices `base` in `quote`, external `SOL/USD` moves between the prior candle and the swap cancel out.
  - **Freshness gates**:
    - Up to the 8 newest 700s clusters per pool request `1s` OHLCV; older overflow clusters go to `1m`.
    - Any swap without a `1s prior_interval_close` within `<= 60s` lag triggers a `1m` fallback query.
    - `1m prior_interval_close` is treated as fresh up to `600s` lag. Candles with `600s < lag <= 3600s` are tagged `STALE_BENCHMARK` and excluded from summary KPIs and charts.

---

## 6. On-Demand Token Top Pools (Cross-Pool Liquidity)
- **Endpoint**: `GET /onchain/networks/solana/tokens/{address}/pools?page=1&sort=h24_volume_usd_desc`
- **Plan**: All / Analyst+
- **Local Route**: `GET /api/pools?token=<baseMint>&currentPool=<poolAddr>&currentReserveUsd=<usd>`
- **Usage**: Loaded lazily when a user expands a row in the swap table. Returns current Solana pools for the same base token (DEX, pair, `reserve_in_usd`, `volume_usd.h24`) to flag whether a deeper pool (`>= 1.25x` reserve) exists or whether slippage came from single-pool/deepest-pool thinness.
- **Caching**: `300s` server TTL (`Cache-Control: no-store` at CDN layer to avoid cross-token query cache collisions), `45 req/min` per-IP guard.

---

## 7. Rate-Limit & Serverless Budget (500 RPM Analyst)
- Typical fresh 25-swap audit: `4–19` CoinGecko requests total (`1` wallet trades, `1` pools/multi, `0–1` fallback tokens/multi, `2–16` clustered OHLCV calls at concurrency `4`).
- Timeout: `8s` per upstream request; up to `2` jittered retries on `429`/`502`/`503`/`504`.
- Cache & protection: `120s` audit TTL + `300s` pool/token/OHLCV TTL + singleflight coalescing + `30s` per-wallet refresh cooldown + `Cache-Control: no-store` CDN isolation + `30 req/min` per-IP guard.
