import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

function loadLocalEnv(): void {
  try {
    const envRaw = fs.readFileSync(path.join(projectRoot, '.env'), 'utf8');
    for (const line of envRaw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx < 1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) value = value.slice(0, commentIdx).trim();
      if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
      if (/^[A-Z0-9_]+$/.test(key) && !process.env[key]) process.env[key] = value;
    }
  } catch {
    // A local .env file is optional; Vercel values come from process.env.
  }
}
loadLocalEnv();

type CgPlan = 'pro' | 'demo';
const CG_PLANS: Record<CgPlan, { base: string; header: string }> = {
  pro: { base: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' },
  demo: { base: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' },
};
let detectedCgPlan: CgPlan | null = null;
const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com';
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const POSITIVE_INTEGER_RE = /^[1-9]\d{0,39}$/;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function getCoinGeckoConfig(): {
  plan: CgPlan;
  apiKey: string;
  apiKeySource: string;
  autoDetect: boolean;
} {
  const genericKey = (process.env.COINGECKO_API_KEY || '').trim();
  const proKey = (process.env.COINGECKO_PRO_API_KEY || genericKey).trim();
  const demoKey = (process.env.COINGECKO_DEMO_API_KEY || genericKey).trim();
  const explicitPlan = (process.env.COINGECKO_PLAN || '').trim().toLowerCase();
  const isExplicit = explicitPlan === 'pro' || explicitPlan === 'demo';
  const plan: CgPlan =
    explicitPlan === 'demo' ? 'demo' : explicitPlan === 'pro' ? 'pro' : detectedCgPlan || (proKey ? 'pro' : 'demo');
  const apiKey = plan === 'pro' ? proKey : demoKey;
  const apiKeySource =
    plan === 'pro'
      ? process.env.COINGECKO_PRO_API_KEY
        ? 'COINGECKO_PRO_API_KEY'
        : genericKey
          ? 'COINGECKO_API_KEY'
          : 'missing'
      : process.env.COINGECKO_DEMO_API_KEY
        ? 'COINGECKO_DEMO_API_KEY'
        : genericKey
          ? 'COINGECKO_API_KEY'
          : 'missing';
  return {
    plan,
    apiKey,
    apiKeySource,
    autoDetect: !isExplicit && Boolean(genericKey) && !process.env.COINGECKO_PRO_API_KEY && !process.env.COINGECKO_DEMO_API_KEY,
  };
}
function getRpcUrl(): string {
  return (process.env.RPC_URL || DEFAULT_RPC_URL).trim();
}
function getJupiterApiKey(): string {
  return (process.env.JUPITER_API_KEY || '').trim();
}
async function cgUpstream(subPath: string, plan: CgPlan, apiKey: string): Promise<globalThis.Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (apiKey) headers[CG_PLANS[plan].header] = apiKey;
  return fetch(CG_PLANS[plan].base + subPath, { headers, signal: AbortSignal.timeout(20_000) });
}
const ALLOWED_RPC_METHODS = new Set(['getBalance', 'getTokenAccountsByOwner', 'getAccountInfo', 'getLatestBlockhash']);

app.use(express.json({ limit: '512kb' }));

app.get('/api/status', (_req: Request, res: Response) => {
  const cg = getCoinGeckoConfig();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    coingeckoConfigured: Boolean(cg.apiKey),
    coingeckoPlan: cg.plan,
    coingeckoKeySource: cg.apiKeySource,
    jupiterConfigured: Boolean(getJupiterApiKey()),
    jupiterAuthMode: getJupiterApiKey() ? 'keyed' : 'keyless',
    rpcConfigured: Boolean(getRpcUrl()),
  });
});

app.use('/api/cg', async (req: Request, res: Response) => {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const subPath = req.url || '';
  if (!subPath.startsWith('/onchain/') && !subPath.startsWith('/simple/')) {
    res.status(400).json({ error: 'Unsupported CoinGecko endpoint path.' });
    return;
  }
  const initialConfig = getCoinGeckoConfig();
  if (!initialConfig.apiKey) {
    res.status(503).json({
      error: 'CoinGecko API key is not configured on the server. Add COINGECKO_API_KEY or a plan-specific key in Vercel Environment Variables, then redeploy.',
      code: 'COINGECKO_KEY_MISSING',
    });
    return;
  }
  try {
    let upstream = await cgUpstream(subPath, initialConfig.plan, initialConfig.apiKey);
    if (initialConfig.autoDetect && (upstream.status === 401 || upstream.status === 403)) {
      const otherPlan: CgPlan = initialConfig.plan === 'pro' ? 'demo' : 'pro';
      const otherKey = otherPlan === 'pro'
        ? (process.env.COINGECKO_PRO_API_KEY || process.env.COINGECKO_API_KEY || '').trim()
        : (process.env.COINGECKO_DEMO_API_KEY || process.env.COINGECKO_API_KEY || '').trim();
      if (otherKey) {
        const retry = await cgUpstream(subPath, otherPlan, otherKey);
        if (retry.ok) {
          detectedCgPlan = otherPlan;
          upstream = retry;
        }
      }
    }
    const body = await upstream.text();
    if (!body.trim()) {
      res.status(502).json({ error: `CoinGecko returned an empty response (HTTP ${upstream.status}).` });
      return;
    }
    try {
      JSON.parse(body);
    } catch {
      res.status(502).json({
        error: `CoinGecko returned a non-JSON response (HTTP ${upstream.status}).`,
        details: body.slice(0, 180),
      });
      return;
    }
    res.status(upstream.status).type('application/json').send(body);
  } catch (err) {
    res.status(502).json({
      error: 'CoinGecko upstream error: ' + (err instanceof Error ? err.message : String(err)),
    });
  }
});

app.post('/api/rpc', async (req: Request, res: Response) => {
  try {
    const { method, params, id = 1 } = req.body ?? {};
    if (typeof method !== 'string' || !ALLOWED_RPC_METHODS.has(method)) {
      res.status(400).json({ error: 'Unsupported RPC method.' });
      return;
    }
    if (
      (method === 'getBalance' || method === 'getTokenAccountsByOwner' || method === 'getAccountInfo') &&
      (!Array.isArray(params) || typeof params[0] !== 'string' || !BASE58_RE.test(params[0]))
    ) {
      res.status(400).json({ error: 'Invalid Solana public key.' });
      return;
    }
    const upstream = await fetch(getRpcUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: Array.isArray(params) ? params : [] }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await upstream.text();
    if (!body.trim()) {
      res.status(502).json({ error: `Solana RPC returned an empty response (HTTP ${upstream.status}).` });
      return;
    }
    try {
      JSON.parse(body);
    } catch {
      res.status(502).json({
        error: `Solana RPC returned a non-JSON response (HTTP ${upstream.status}).`,
        details: body.slice(0, 180),
      });
      return;
    }
    res.status(upstream.status).type('application/json').send(body);
  } catch (err) {
    res.status(502).json({
      error: 'Solana RPC upstream error: ' + (err instanceof Error ? err.message : String(err)),
    });
  }
});

app.get('/api/quote', async (req: Request, res: Response) => {
  const apiKey = getJupiterApiKey();
  const inputMint = String(req.query.inputMint || '');
  const outputMint = String(req.query.outputMint || '');
  const amount = String(req.query.amount || '');
  const taker = req.query.taker === undefined ? '' : String(req.query.taker);
  const slippageBps = Number(req.query.slippageBps ?? 100);
  if (!BASE58_RE.test(inputMint) || !BASE58_RE.test(outputMint)) {
    res.status(400).json({ error: 'Invalid inputMint or outputMint address.' });
    return;
  }
  if (!POSITIVE_INTEGER_RE.test(amount)) {
    res.status(400).json({ error: 'Amount must be a positive integer in base units.' });
    return;
  }
  if (taker && !BASE58_RE.test(taker)) {
    res.status(400).json({ error: 'Invalid taker wallet address.' });
    return;
  }
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5000) {
    res.status(400).json({ error: 'slippageBps must be an integer between 0 and 5000.' });
    return;
  }
  const params = new URLSearchParams({
    inputMint, outputMint, amount, maxSupportedTransactionVersion: '0',
  });
  if (taker) params.set('taker', taker);
  if (req.query.slippageBps !== undefined) params.set('slippageBps', String(slippageBps));
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (apiKey) headers['x-api-key'] = apiKey;
    const upstream = await fetch('https://api.jup.ag/swap/v2/order?' + params.toString(), {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
    const body = await upstream.text();
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(body) as Record<string, unknown>;
    } catch {
      payload = { error: body || 'Jupiter returned an unreadable response.' };
    }
    if (!upstream.ok) {
      const message = payload.errorMessage || payload.error || payload.message || ('Jupiter returned HTTP ' + upstream.status);
      res.status(upstream.status).json({ ...payload, error: String(message) });
      return;
    }
    res.status(200).json(payload);
  } catch (err) {
    res.status(502).json({
      error: 'Jupiter order request failed: ' + (err instanceof Error ? err.message : String(err)),
    });
  }
});

app.post('/api/execute', async (req: Request, res: Response) => {
  const apiKey = getJupiterApiKey();
  const { signedTransaction, requestId, lastValidBlockHeight } = req.body ?? {};
  if (
    typeof signedTransaction !== 'string' ||
    signedTransaction.length === 0 ||
    !BASE64_RE.test(signedTransaction) ||
    typeof requestId !== 'string' ||
    requestId.length < 8 ||
    requestId.length > 256
  ) {
    res.status(400).json({ error: 'Invalid signedTransaction or requestId.' });
    return;
  }
  const executeBody: Record<string, string> = { signedTransaction, requestId };
  if (typeof lastValidBlockHeight === 'string' && /^\d+$/.test(lastValidBlockHeight)) {
    executeBody.lastValidBlockHeight = lastValidBlockHeight;
  }
  try {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (apiKey) headers['x-api-key'] = apiKey;
    const upstream = await fetch('https://api.jup.ag/swap/v2/execute', {
      method: 'POST',
      headers,
      body: JSON.stringify(executeBody),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await upstream.text();
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      payload = { error: body || 'Jupiter returned an unreadable execute response.' };
    }
    res.status(upstream.status).json(payload);
  } catch (err) {
    res.status(502).json({
      error: 'Jupiter execute request failed: ' + (err instanceof Error ? err.message : String(err)),
    });
  }
});

export default app;
