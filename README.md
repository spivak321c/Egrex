# Egress — Liquidity-Aware Execution & Exit Terminal for Solana

**Superteam × CoinGecko Long Tail Hackathon Track:** *Trading & Financial Markets with CoinGecko Data*  
**Solana Request for Startups:** *Perps and Onchain Trading* (Anatoly Yakovenko)

Wallets display `spot price × balance`. In long-tail Solana tokens and tokenized equities, that number is fiction—a single-pool market sell suffers severe price impact, concentrated-liquidity (CLMM) ticks thin out rapidly away from spot, and low-volume pairs take days to unwind.

**Egress** marks any Solana wallet (native `SOL`, SPL, and Token-2022) to its **realizable multi-pool exit value**, computes optimal **Lagrange split-routing** across DEX pools, schedules **TWAP exit tranches**, surfaces **microstructure risk flags**, and cross-checks estimates against **live executable Jupiter quotes**.

---

## Core Capabilities

1. **Wallet Exit Audit**
   - Connects directly to Solana browser wallets (Phantom / Solflare / Backpack) or inspects any base58 wallet address read-only.
   - Fetches native `SOL` (`getBalance`) alongside all SPL and Token-2022 accounts (`getTokenAccountsByOwner`).
   - Solves optimal split-route allocation across up to 6 active CoinGecko pools per token, comparing **Naive Single-Pool Dump** vs **Optimal Multi-Pool Split**.
   - Surfaces explicit risk flags: Single-Pool Dependency, Net Sell-Flow Imbalance, Pool Under 7 Days Old, High FDV/TVL Overhang, CLMM Range Risk, and Multi-Week Exit Horizon.
   - Exports a full CSV audit report.

2. **Pre-Trade Exit Sizer**
   - Search any Solana token by symbol or mint before buying.
   - Calculates round-trip friction (entry + exit impact + fees), maximum position size under a chosen impact cap (`1%`, `2%`, `5%`), and TWAP clip cadence.
   - Cross-references CoinGecko 24h hourly OHLCV range and recent pool swap sizes so you know if your order exceeds largest recent trades.

3. **Long-Tail Execution Depth Radar**
   - Streams CoinGecko trending Solana pools and ranks tokens by **actual $10,000 exit slippage**, **2%-impact safe clip**, and **24h buy/sell order flow**, letting traders separate genuinely liquid venues from exit-liquidity traps.

4. **Live Jupiter Route Verification & Non-Custodial Execution**
   - Cross-checks mathematical pool estimates against real Jupiter aggregator quotes (`/api/quote`) and builds unsigned swap transactions (`/api/swap`) for connected Solana wallets.

---

## How CoinGecko API Is Used

All CoinGecko requests are proxied server-side in `server.ts` so `COINGECKO_API_KEY` never reaches the browser:

- `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` — Batch token pricing and pool reserves for wallet audits.
- `GET /onchain/networks/solana/tokens/{mint}/pools?include=dex` — Full multi-pool fragmentation breakdown for split routing.
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=24` — 24-hour realized volatility band.
- `GET /onchain/networks/solana/pools/{pool}/trades` — Recent swap size distribution for order-size sanity checks.
- `GET /onchain/networks/solana/trending_pools?include=base_token,dex` — Live Solana depth radar.
- `GET /onchain/search/pools?query={q}&network=solana` — Instant token and pool discovery.

Data by [CoinGecko API](https://www.coingecko.com/en/api).

---

## Run Locally

```bash
cp .env.example .env   # Add COINGECKO_API_KEY and COINGECKO_PLAN=pro|demo
npm install
npm test               # Runs unit tests for multi-pool split math & CLMM depth adjustments
npm run dev            # Starts Express + Vite on http://localhost:3000
```

Production build & start:

```bash
npm run build
NODE_ENV=production npm start
```

---

## Honest Limits

- Constant-product marginal impact is applied per pool with a 35% effective-depth discount on concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM). Actual tick distributions can vary—use **Verify Live Quote** inside any token drawer to compare against live Jupiter routing.
- An offline **Benchmark** mode is explicitly labeled as deterministic sample data so math and visualizations can be inspected when `COINGECKO_API_KEY` is not configured.
- Informational execution risk analytics only; not financial advice.
