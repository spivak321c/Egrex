import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load local .env if present (never overwrite existing env vars)
try {
  const envRaw = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of envRaw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    const commentIdx = val.indexOf(' #');
    if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
    if (/^(['"]).*\1$/.test(val)) val = val.slice(1, -1);
    if (/^[A-Z0-9_]+$/.test(key) && !process.env[key]) {
      process.env[key] = val;
    }
  }
} catch {
  // .env optional in container runtime
}

const COINGECKO_API_KEY = (process.env.COINGECKO_API_KEY || '').trim();
const EXPLICIT_PLAN = (process.env.COINGECKO_PLAN || '').trim().toLowerCase();
const RPC_URL = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
const PORT = Number(process.env.PORT) || 3000;

type CgPlan = 'pro' | 'demo';
const CG_PLANS: Record<CgPlan, { base: string; header: string }> = {
  pro: { base: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' },
  demo: { base: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' },
};
// If COINGECKO_PLAN is unset we don't know whether the key is Analyst (pro) or Demo, so we
// start with pro and remember the plan that actually works.
let COINGECKO_PLAN: CgPlan =
  EXPLICIT_PLAN === 'demo' ? 'demo' : EXPLICIT_PLAN === 'pro' ? 'pro' : COINGECKO_API_KEY ? 'pro' : 'demo';
const planIsAutoDetected = EXPLICIT_PLAN !== 'demo' && EXPLICIT_PLAN !== 'pro';

async function cgUpstream(subPath: string, plan: CgPlan): Promise<globalThis.Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (COINGECKO_API_KEY) headers[CG_PLANS[plan].header] = COINGECKO_API_KEY;
  return fetch(CG_PLANS[plan].base + subPath, { headers });
}

const ALLOWED_RPC_METHODS = new Set([
  'getBalance',
  'getTokenAccountsByOwner',
  'getAccountInfo',
  'getLatestBlockhash',
]);

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const app = express();
app.use(express.json({ limit: '256kb' }));

// Health & config status (exposes boolean flags only, never secrets)
app.get('/api/status', (_req: Request, res: Response) => {
  res.json({
    coingeckoConfigured: Boolean(COINGECKO_API_KEY),
    plan: COINGECKO_PLAN,
    rpcConfigured: Boolean(RPC_URL),
  });
});

// Server-side CoinGecko Onchain proxy (strictly scoped to /onchain/ endpoints)
app.use('/api/cg', async (req: Request, res: Response) => {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  try {
    const subPath = req.url;
    if (!subPath.startsWith('/onchain/') && !subPath.startsWith('/simple/')) {
      res.status(400).json({ error: 'Unsupported CoinGecko endpoint path.' });
      return;
    }
    let upstream = await cgUpstream(subPath, COINGECKO_PLAN);
    if (COINGECKO_API_KEY && planIsAutoDetected && (upstream.status === 401 || upstream.status === 403)) {
      const other: CgPlan = COINGECKO_PLAN === 'pro' ? 'demo' : 'pro';
      const retry = await cgUpstream(subPath, other);
      if (retry.ok) {
        COINGECKO_PLAN = other;
        console.log(`CoinGecko key accepted on "${other}" plan; set COINGECKO_PLAN=${other} to skip auto-detect.`);
        upstream = retry;
      }
    }
    const body = await upstream.text();
    res.status(upstream.status).type('application/json').send(body);
  } catch (err) {
    res.status(502).json({
      error: `CoinGecko upstream error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

// Server-side Solana JSON-RPC proxy (allowlisted read-only methods)
app.post('/api/rpc', async (req: Request, res: Response) => {
  try {
    const { method, params, id = 1 } = req.body ?? {};
    if (typeof method !== 'string' || !ALLOWED_RPC_METHODS.has(method)) {
      res.status(400).json({ error: 'Unsupported RPC method.' });
      return;
    }
    if (
      (method === 'getBalance' || method === 'getTokenAccountsByOwner') &&
      (!Array.isArray(params) || typeof params[0] !== 'string' || !BASE58_RE.test(params[0]))
    ) {
      res.status(400).json({ error: 'Invalid Solana public key.' });
      return;
    }
    const upstream = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    const body = await upstream.text();
    res.status(upstream.status).type('application/json').send(body);
  } catch (err) {
    res.status(502).json({
      error: `Solana RPC upstream error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

// Live executable Jupiter Quote proxy for cross-checking pool math vs actual DEX routing
app.get('/api/quote', async (req: Request, res: Response) => {
  try {
    const inputMint = String(req.query.inputMint || '');
    const outputMint = String(req.query.outputMint || '');
    const amount = String(req.query.amount || '');
    const slippageBps = String(req.query.slippageBps || '100');

    if (!BASE58_RE.test(inputMint) || !BASE58_RE.test(outputMint)) {
      res.status(400).json({ error: 'Invalid inputMint or outputMint address.' });
      return;
    }
    if (!/^\d+$/.test(amount) || amount === '0') {
      res.status(400).json({ error: 'Amount must be a positive integer in base units.' });
      return;
    }
    const bps = Number(slippageBps);
    if (!Number.isFinite(bps) || bps < 1 || bps > 5000) {
      res.status(400).json({ error: 'slippageBps must be between 1 and 5000.' });
      return;
    }

    const qs = new URLSearchParams({
      inputMint,
      outputMint,
      amount,
      slippageBps: String(Math.round(bps)),
    });

    const endpoints = [
      `https://lite-api.jup.ag/swap/v1/quote?${qs.toString()}`,
      `https://quote-api.jup.ag/v6/quote?${qs.toString()}`,
    ];

    let lastStatus = 502;
    let lastBody = JSON.stringify({ error: 'Jupiter quote endpoints unreachable.' });

    for (const url of endpoints) {
      try {
        const upstream = await fetch(url, { headers: { accept: 'application/json' } });
        lastStatus = upstream.status;
        lastBody = await upstream.text();
        if (upstream.ok) {
          res.status(200).type('application/json').send(lastBody);
          return;
        }
      } catch {
        // try next endpoint
      }
    }

    res.status(lastStatus).type('application/json').send(lastBody);
  } catch (err) {
    res.status(502).json({
      error: `Jupiter quote error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

// Live Jupiter Swap Transaction builder (returns unsigned base64 VersionedTransaction for client wallet signing)
app.post('/api/swap', async (req: Request, res: Response) => {
  try {
    const { quoteResponse, userPublicKey } = req.body ?? {};
    if (!quoteResponse || typeof userPublicKey !== 'string' || !BASE58_RE.test(userPublicKey)) {
      res.status(400).json({ error: 'Invalid quoteResponse or userPublicKey.' });
      return;
    }
    const endpoints = [
      'https://lite-api.jup.ag/swap/v1/swap',
      'https://quote-api.jup.ag/v6/swap',
    ];
    let lastStatus = 502;
    let lastBody = JSON.stringify({ error: 'Jupiter swap builder unreachable.' });
    for (const url of endpoints) {
      try {
        const upstream = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            quoteResponse,
            userPublicKey,
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
          }),
        });
        lastStatus = upstream.status;
        lastBody = await upstream.text();
        if (upstream.ok) {
          res.status(200).type('application/json').send(lastBody);
          return;
        }
      } catch {
        // try next endpoint
      }
    }
    res.status(lastStatus).type('application/json').send(lastBody);
  } catch (err) {
    res.status(502).json({
      error: `Jupiter swap build error: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Egress server running on http://0.0.0.0:${PORT} (mode=${isProd ? 'prod' : 'dev'}, coingecko=${COINGECKO_API_KEY ? COINGECKO_PLAN : 'unset'})`,
    );
  });
}

startServer();
