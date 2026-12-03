# Agent setup: CoinGecko + Solana

Run from the Egress repository root.

## Install Agent Skills

```bash
npx skills add coingecko/skills -g -y
npx skills add https://github.com/solana-foundation/solana-dev-skill
```

The CoinGecko skill provides live endpoint, API key, plan, and rate-limit guidance. The Solana skill covers current Solana development, wallets, transactions, and security.

## Configure Claude Code MCP

The checked-in `.mcp.json` declares both HTTP servers. You can also add them explicitly:

```bash
claude mcp add --transport http coingecko https://mcp.pro-api.coingecko.com/mcp
claude mcp add --transport http coingecko-docs https://docs.coingecko.com/mcp
```

These are developer-agent connections, not runtime dependencies of the deployed application.

## CoinGecko TypeScript SDK

The `@coingecko/coingecko-typescript` dependency is already installed. Instantiate it only in server-side modules:

```ts
import Coingecko from '@coingecko/coingecko-typescript';

const coingecko = new Coingecko({
  proAPIKey: process.env.COINGECKO_PRO_API_KEY ?? process.env.COINGECKO_API_KEY,
  demoAPIKey: process.env.COINGECKO_DEMO_API_KEY,
  environment: process.env.COINGECKO_PLAN === 'demo' ? 'demo' : 'pro',
});
```

Never use `VITE_*` variables for provider credentials. Read the live SDK documentation before adding SDK endpoint calls.
