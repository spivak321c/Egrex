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
   - Cross-checks modeled impact against Jupiter Swap API v2 orders, lets the connected wallet sign the order, and sends the signed transaction to Jupiter's managed `/execute` endpoint.

---

## How CoinGecko API Is Used

All CoinGecko requests are proxied server-side in `src/server/app.ts` through a Vercel Function at `api/[...path].ts`. The key is read from the server's `process.env` at request time and never reaches the browser:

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
cp .env.example .env   # Add COINGECKO_API_KEY and JUPITER_API_KEY
bun install
bun run test               # Runs unit tests for multi-pool split math & CLMM depth adjustments
bun run dev            # Starts Express + Vite on http://localhost:3000
```

Production build & start:

```bash
bun run build
NODE_ENV=production bun run start
```

---

## Deploy to Vercel

The frontend is built with Vite, while `api/[...path].ts` exposes the shared Express API routes as a Vercel Function.

1. In Vercel, open **Project → Settings → Environment Variables**.
2. Add `COINGECKO_API_KEY` (Analyst/Pro key) and set `COINGECKO_PLAN=pro`. Do not prefix either variable with `VITE_`.
3. (Optional) Add `JUPITER_API_KEY` from the [Jupiter Developer Portal](https://developers.jup.ag/portal). Keyless Swap API v2 works for prototyping at 0.5 requests/second; a free key raises the general API limit to 1 request/second and provides usage analytics. `/execute` has its own higher keyless limit.
4. Select Production, Preview, and/or Development scopes as required, save, then create a new deployment. Vercel applies changed environment variables only to new deployments.
5. Visit `/api/status`. It should report `coingeckoConfigured: true`; `jupiterAuthMode` will be `keyless` or `keyed`. The endpoint exposes no secret values.

For separate CoinGecko keys, use `COINGECKO_PRO_API_KEY` or `COINGECKO_DEMO_API_KEY`. See [Agent setup](docs/AGENT_SETUP.md) for the requested skills, Claude MCP servers, and SDK setup.

## Honest Limits

- Constant-product marginal impact is applied per pool with a 35% effective-depth discount on concentrated-liquidity pools (Orca Whirlpools, Raydium CLMM, Meteora DLMM). Actual tick distributions can vary—use **Verify Live Quote** inside any token drawer to compare against live Jupiter routing.
- An offline **Benchmark** mode is explicitly labeled as deterministic sample data so math and visualizations can be inspected when `COINGECKO_API_KEY` is not configured.
- Informational execution risk analytics only; not financial advice.
