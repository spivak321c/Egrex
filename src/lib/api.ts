import {
  classifyPoolModel,
  classifyVerdict,
  daysToExit,
  defaultPoolFee,
  safeClipSize,
  singlePoolProceeds,
} from './egressMath.ts';
import type {
  HoldingInput,
  JupiterQuoteResponse,
  OhlcvCandle,
  PoolSnapshot,
  PoolTrade,
  TrendingDepthItem,
} from './types.ts';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

export interface ServerStatus {
  coingeckoConfigured: boolean;
  plan: string;
  rpcConfigured: boolean;
  jupiterConfigured: boolean;
  coingeckoKeySource?: string;
  statusError?: string;
}

/** Parse API responses without leaking JSON.parse's empty-body/HTML errors. */
export async function readJsonResponse<T>(response: Response, source: string): Promise<T> {
  const body = await response.text();
  const contentType = response.headers.get('content-type') || 'unknown content type';

  if (!body.trim()) {
    throw new Error(
      `${source} returned an empty response (HTTP ${response.status}, ${contentType}). Check that Vercel routes /api/* to the Egress API function.`
    );
  }

  try {
    return JSON.parse(body) as T;
  } catch {
    const preview = body.trim().split(String.fromCharCode(10)).join(' ').slice(0, 160);
    throw new Error(
      `${source} returned a non-JSON response (HTTP ${response.status}, ${contentType}). The request may have been rewritten to the frontend instead of reaching the API. Response: ${preview}`
    );
  }
}

export interface RawBalance {
  mint: string;
  amount: number;
  decimals: number;
  isNativeSol?: boolean;
}

export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: { toString(): string; toBase58?: () => string } | null;
  // Phantom/Backpack resolve { publicKey }; Solflare (extension) may resolve a boolean or nothing,
  // so callers must never assume the return value carries the key.
  connect: (opts?: unknown) => Promise<unknown>;
  disconnect?: () => Promise<void>;
  signTransaction?: (tx: unknown) => Promise<unknown>;
  signAndSendTransaction?: (tx: unknown) => Promise<{ signature: string } | string>;
}

type WalletWindow = {
  solana?: SolanaWalletProvider;
  phantom?: { solana?: SolanaWalletProvider };
  solflare?: SolanaWalletProvider;
  backpack?: SolanaWalletProvider;
};

let activeProvider: SolanaWalletProvider | null = null;

/** All injected Solana wallets, Solflare first, de-duplicated. */
export function listWalletProviders(): SolanaWalletProvider[] {
  if (typeof window === 'undefined') return [];
  const w = window as unknown as WalletWindow;
  const candidates: Array<SolanaWalletProvider | undefined> = [
    w.solflare,
    w.phantom?.solana,
    w.backpack,
    // Generic window.solana is only trusted if it identifies itself as a known wallet
    w.solana && (w.solana.isPhantom || w.solana.isSolflare || w.solana.isBackpack)
      ? w.solana
      : undefined,
  ];
  const out: SolanaWalletProvider[] = [];
  for (const c of candidates) {
    if (c && typeof c.connect === 'function' && !out.includes(c)) out.push(c);
  }
  return out;
}

/** The wallet the user connected with, otherwise the first detected wallet. */
export function getWalletProvider(): SolanaWalletProvider | null {
  return activeProvider ?? listWalletProviders()[0] ?? null;
}

function keyToString(k: unknown): string | null {
  if (typeof k === 'string') return BASE58_ADDR_RE.test(k) ? k : null;
  if (!k || (typeof k !== 'object' && typeof k !== 'function')) return null;
  try {
    const obj = k as { toBase58?: unknown; toString?: unknown };
    const str =
      typeof obj.toBase58 === 'function'
        ? (obj.toBase58 as () => unknown)()
        : typeof obj.toString === 'function'
          ? (obj.toString as () => unknown)()
          : null;
    return typeof str === 'string' && BASE58_ADDR_RE.test(str) ? str : null;
  } catch {
    // Wallet extensions can expose partially initialized public-key objects.
    return null;
  }
}

const BASE58_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Connects to an injected wallet and returns the base58 address.
 * Handles Solflare's differing connect() return shape by falling back to provider.publicKey.
 */
export async function connectWallet(): Promise<{ address: string; provider: SolanaWalletProvider }> {
  const providers = listWalletProviders();
  if (providers.length === 0) {
    throw new Error(
      'No Solana browser wallet detected (Solflare, Phantom or Backpack). Install/unlock one, or paste a wallet address to audit read-only.',
    );
  }
  let lastErr: unknown = null;
  for (const provider of providers) {
    try {
      const res = (await provider.connect()) as { publicKey?: unknown } | boolean | undefined;
      const fromResult =
        res && typeof res === 'object' ? keyToString((res as { publicKey?: unknown }).publicKey) : null;
      const address = fromResult ?? keyToString(provider.publicKey);
      if (!address) {
        throw new Error('Wallet connected but did not return a public key. Unlock it and try again.');
      }
      activeProvider = provider;
      return { address, provider };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Wallet connection rejected');
}

export async function disconnectWallet(): Promise<void> {
  const p = activeProvider;
  activeProvider = null;
  try {
    await p?.disconnect?.();
  } catch {
    // ignore disconnect errors
  }
}

export async function fetchServerStatus(): Promise<ServerStatus> {
  try {
    const res = await fetch('/api/status', {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    const json = await readJsonResponse<Record<string, unknown>>(res, 'Egress API status endpoint');
    if (!res.ok) {
      throw new Error(
        typeof json.error === 'string' ? json.error : `Egress API status failed with HTTP ${res.status}.`
      );
    }
    return {
      coingeckoConfigured: Boolean(json.coingeckoConfigured),
      plan: String(json.coingeckoPlan || json.plan || 'demo'),
      rpcConfigured: Boolean(json.rpcConfigured),
      jupiterConfigured: Boolean(json.jupiterConfigured),
      coingeckoKeySource: typeof json.coingeckoKeySource === 'string' ? json.coingeckoKeySource : undefined,
    };
  } catch (error) {
    return {
      coingeckoConfigured: false,
      plan: 'demo',
      rpcConfigured: true,
      jupiterConfigured: false,
      statusError: error instanceof Error ? error.message : 'Could not read Egress API status.',
    };
  }
}

async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch('/api/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await readJsonResponse<{ result?: T; error?: { message?: string } | string }>(
    res,
    'Solana RPC endpoint'
  );
  if (!res.ok || json.error) {
    throw new Error(`Solana RPC: ${typeof json.error === 'string' ? json.error : json.error?.message || res.statusText}`);
  }
  return json.result as T;
}

async function cgFetch<T>(path: string): Promise<T> {
  const res = await fetch(`/api/cg${path}`);
  const payload = await readJsonResponse<unknown>(res, 'CoinGecko API proxy');
  if (!res.ok) {
    const apiError =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error?: unknown }).error || '')
        : '';
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        'CoinGecko returned unauthorized (401/403). Check COINGECKO_API_KEY and COINGECKO_PLAN (pro = Analyst/paid key, demo = free Demo key).',
      );
    }
    if (res.status === 429) {
      throw new Error('CoinGecko rate limit reached (429). Wait a few seconds and retry.');
    }
    throw new Error(apiError || `CoinGecko API returned HTTP ${res.status}`);
  }
  return payload as T;
}

export async function fetchWalletBalances(ownerAddress: string): Promise<RawBalance[]> {
  const [nativeRes, splRes, t22Res] = await Promise.all([
    rpcCall<{ value: number }>('getBalance', [ownerAddress]),
    rpcCall<{
      value: Array<{
        account: {
          data: {
            parsed: {
              info: {
                mint: string;
                tokenAmount: { uiAmount: number | null; decimals: number };
              };
            };
          };
        };
      }>;
    }>('getTokenAccountsByOwner', [
      ownerAddress,
      { programId: TOKEN_PROGRAM },
      { encoding: 'jsonParsed' },
    ]),
    rpcCall<{
      value: Array<{
        account: {
          data: {
            parsed: {
              info: {
                mint: string;
                tokenAmount: { uiAmount: number | null; decimals: number };
              };
            };
          };
        };
      }>;
    }>('getTokenAccountsByOwner', [
      ownerAddress,
      { programId: TOKEN_2022_PROGRAM },
      { encoding: 'jsonParsed' },
    ]),
  ]);

  const byMint = new Map<string, RawBalance>();

  const solUi = (nativeRes?.value || 0) / 1e9;
  if (solUi > 0.0001) {
    byMint.set(SOL_MINT, { mint: SOL_MINT, amount: solUi, decimals: 9, isNativeSol: true });
  }

  for (const item of [...(splRes?.value || []), ...(t22Res?.value || [])]) {
    const info = item?.account?.data?.parsed?.info;
    if (!info) continue;
    const amt = info.tokenAmount?.uiAmount || 0;
    if (!(amt > 0)) continue;
    const existing = byMint.get(info.mint);
    byMint.set(info.mint, {
      mint: info.mint,
      amount: (existing?.amount || 0) + amt,
      decimals: info.tokenAmount?.decimals ?? 6,
      isNativeSol: existing?.isNativeSol,
    });
  }

  return Array.from(byMint.values());
}

interface CgIncludedItem {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string } | Array<{ id: string }> }>;
}

function parsePoolAttributes(
  id: string,
  attr: Record<string, unknown>,
  dexIdOverride?: string,
): PoolSnapshot {
  const address = String(attr.address || id.replace(/^solana_/, ''));
  const name = String(attr.name || 'SOL / Token');
  const dexId = dexIdOverride || String(attr.dex_id || (name.toLowerCase().includes('whirlpool') ? 'orca' : 'solana-dex'));
  const model = classifyPoolModel(dexId, name);
  const tvlUsd = Number(attr.reserve_in_usd || 0);
  const volObj = attr.volume_usd as Record<string, unknown> | undefined;
  const vol24hUsd = Number(volObj?.h24 || 0);
  const txObj = (attr.transactions as Record<string, { buys?: number; sells?: number }> | undefined)?.h24;
  const buys24h = Number(txObj?.buys || 0);
  const sells24h = Number(txObj?.sells || 0);
  const pctObj = attr.price_change_percentage as Record<string, unknown> | undefined;
  const priceChange24h = Number(pctObj?.h24 || 0);
  const fdvUsd = attr.fdv_usd ? Number(attr.fdv_usd) : null;
  const poolCreatedAt = attr.pool_created_at ? String(attr.pool_created_at) : null;

  return {
    address,
    name,
    dexId,
    model,
    tvlUsd: Number.isFinite(tvlUsd) ? tvlUsd : 0,
    vol24hUsd: Number.isFinite(vol24hUsd) ? vol24hUsd : 0,
    feeRate: defaultPoolFee(dexId, model),
    buys24h: Number.isFinite(buys24h) ? buys24h : 0,
    sells24h: Number.isFinite(sells24h) ? sells24h : 0,
    priceChange24h: Number.isFinite(priceChange24h) ? priceChange24h : 0,
    fdvUsd: fdvUsd && Number.isFinite(fdvUsd) ? fdvUsd : null,
    poolCreatedAt,
  };
}

export async function enrichHoldings(balances: RawBalance[]): Promise<HoldingInput[]> {
  const out: HoldingInput[] = [];
  for (let i = 0; i < balances.length; i += 30) {
    const chunk = balances.slice(i, i + 30);
    const mints = chunk.map((b) => encodeURIComponent(b.mint)).join(',');
    const json = await cgFetch<{
      data?: CgIncludedItem[];
      included?: CgIncludedItem[];
    }>(`/onchain/networks/solana/tokens/multi/${mints}?include=top_pools`);

    const included = json.included || [];
    const poolMap = new Map<string, PoolSnapshot>();
    const dexMap = new Map<string, string>();

    for (const inc of included) {
      if (inc.type === 'dex') {
        dexMap.set(inc.id, String(inc.attributes?.name || inc.id));
      }
    }
    for (const inc of included) {
      if (inc.type === 'pool') {
        const dexRel = inc.relationships?.dex?.data;
        const dexId =
          !Array.isArray(dexRel) && dexRel?.id ? dexMap.get(dexRel.id) || dexRel.id : undefined;
        poolMap.set(inc.id, parsePoolAttributes(inc.id, inc.attributes || {}, dexId));
      }
    }

    const tokenByAddr = new Map<string, CgIncludedItem>();
    for (const tok of json.data || []) {
      const addr = String(tok.attributes?.address || '');
      if (addr) tokenByAddr.set(addr, tok);
    }

    for (const bal of chunk) {
      const tok = tokenByAddr.get(bal.mint);
      const attr = tok?.attributes || {};
      const relPools = tok?.relationships?.top_pools?.data;
      const pools = Array.isArray(relPools)
        ? relPools
            .map((ref) => poolMap.get(ref.id))
            .filter((p): p is PoolSnapshot => Boolean(p))
            .sort((a, b) => b.tvlUsd - a.tvlUsd)
        : [];

      const rawPrice = attr.price_usd ? Number(attr.price_usd) : null;
      const fdvUsd = attr.fdv_usd ? Number(attr.fdv_usd) : null;

      out.push({
        mint: bal.mint,
        symbol: bal.isNativeSol
          ? 'SOL'
          : String(attr.symbol || `${bal.mint.slice(0, 4)}…`),
        name: bal.isNativeSol
          ? 'Solana (Native)'
          : String(attr.name || attr.symbol || bal.mint.slice(0, 8)),
        decimals: Number(attr.decimals ?? bal.decimals ?? 6),
        amount: bal.amount,
        priceUsd: rawPrice && Number.isFinite(rawPrice) ? rawPrice : null,
        isNativeSol: bal.isNativeSol,
        pools,
        fdvUsd: fdvUsd && Number.isFinite(fdvUsd) ? fdvUsd : null,
      });
    }
  }
  return out;
}

export async function fetchTokenPools(mint: string): Promise<PoolSnapshot[]> {
  const json = await cgFetch<{ data?: CgIncludedItem[]; included?: CgIncludedItem[] }>(
    `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools?include=dex&page=1`,
  );
  const dexMap = new Map<string, string>();
  for (const inc of json.included || []) {
    if (inc.type === 'dex') dexMap.set(inc.id, String(inc.attributes?.name || inc.id));
  }
  return (json.data || [])
    .map((p) => {
      const dexRel = p.relationships?.dex?.data;
      const dexId =
        !Array.isArray(dexRel) && dexRel?.id ? dexMap.get(dexRel.id) || dexRel.id : undefined;
      return parsePoolAttributes(p.id, p.attributes || {}, dexId);
    })
    .sort((a, b) => b.tvlUsd - a.tvlUsd);
}

export async function fetchPoolOhlcv(poolAddress: string): Promise<OhlcvCandle[]> {
  const json = await cgFetch<{
    data?: { attributes?: { ohlcv_list?: number[][] } };
  }>(`/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?limit=24`);

  const list = json.data?.attributes?.ohlcv_list || [];
  return list
    .map((row) => ({
      timestamp: Number(row[0] || 0),
      open: Number(row[1] || 0),
      high: Number(row[2] || 0),
      low: Number(row[3] || 0),
      close: Number(row[4] || 0),
      volumeUsd: Number(row[5] || 0),
    }))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchPoolTrades(poolAddress: string): Promise<PoolTrade[]> {
  const json = await cgFetch<{ data?: CgIncludedItem[] }>(
    `/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}/trades`,
  );
  return (json.data || []).slice(0, 30).map((t) => {
    const a = t.attributes || {};
    return {
      txHash: String(a.tx_hash || t.id),
      timestamp: String(a.block_timestamp || ''),
      kind: String(a.kind || 'sell') === 'buy' ? 'buy' : 'sell',
      volumeUsd: Number(a.volume_in_usd || 0),
      priceUsd: Number(a.price_to_usd || a.price_from_usd || 0),
    };
  });
}

function mapPoolItemToTrending(
  item: CgIncludedItem,
  tokenMap: Map<string, CgIncludedItem>,
  dexMap: Map<string, string>,
): TrendingDepthItem | null {
  const attr = item.attributes || {};
  const baseRel = item.relationships?.base_token?.data;
  const baseId = !Array.isArray(baseRel) ? baseRel?.id : undefined;
  const baseToken = baseId ? tokenMap.get(baseId) : undefined;
  const baseAttr = baseToken?.attributes || {};

  const dexRel = item.relationships?.dex?.data;
  const dexId =
    !Array.isArray(dexRel) && dexRel?.id ? dexMap.get(dexRel.id) || dexRel.id : 'solana-dex';

  const pool = parsePoolAttributes(item.id, attr, dexId);
  const mint = String(
    baseAttr.address || (baseId ? baseId.replace(/^solana_/, '') : ''),
  );
  if (!mint) return null;

  const priceUsd = Number(attr.base_token_price_usd || baseAttr.price_usd || 0);
  if (!(priceUsd > 0) || !(pool.tvlUsd > 0)) return null;

  const symbol = String(baseAttr.symbol || pool.name.split('/')[0]?.trim() || mint.slice(0, 4));
  const name = String(baseAttr.name || symbol);
  const fdvUsd = pool.fdvUsd ?? (attr.fdv_usd ? Number(attr.fdv_usd) : null);

  const testExitUsd = 10_000;
  const proceeds10k = singlePoolProceeds(testExitUsd, pool.tvlUsd, pool.model, pool.feeRate);
  const slippage10kPct = Math.max(0, (1 - proceeds10k / testExitUsd) * 100);
  const safeClipUsd = safeClipSize(pool.tvlUsd, pool.model, 0.02);
  const days10k = daysToExit(testExitUsd, pool.vol24hUsd);
  const verdict = classifyVerdict(slippage10kPct / 100, days10k);
  const tvlToFdvRatio = fdvUsd && fdvUsd > 0 ? pool.tvlUsd / fdvUsd : null;

  return {
    mint,
    symbol,
    name,
    poolAddress: pool.address,
    dexId: pool.dexId,
    model: pool.model,
    priceUsd,
    tvlUsd: pool.tvlUsd,
    vol24hUsd: pool.vol24hUsd,
    fdvUsd,
    buys24h: pool.buys24h,
    sells24h: pool.sells24h,
    priceChange24h: pool.priceChange24h,
    slippage10kPct,
    safeClipUsd,
    tvlToFdvRatio,
    verdict,
  };
}

export async function fetchTrendingSolanaPools(): Promise<TrendingDepthItem[]> {
  const json = await cgFetch<{ data?: CgIncludedItem[]; included?: CgIncludedItem[] }>(
    '/onchain/networks/solana/trending_pools?include=base_token,dex',
  );
  const tokenMap = new Map<string, CgIncludedItem>();
  const dexMap = new Map<string, string>();
  for (const inc of json.included || []) {
    if (inc.type === 'token') tokenMap.set(inc.id, inc);
    if (inc.type === 'dex') dexMap.set(inc.id, String(inc.attributes?.name || inc.id));
  }
  return (json.data || [])
    .map((item) => mapPoolItemToTrending(item, tokenMap, dexMap))
    .filter((x): x is TrendingDepthItem => Boolean(x));
}

export async function searchSolanaPools(query: string): Promise<TrendingDepthItem[]> {
  const json = await cgFetch<{ data?: CgIncludedItem[]; included?: CgIncludedItem[] }>(
    `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token,dex`,
  );
  const tokenMap = new Map<string, CgIncludedItem>();
  const dexMap = new Map<string, string>();
  for (const inc of json.included || []) {
    if (inc.type === 'token') tokenMap.set(inc.id, inc);
    if (inc.type === 'dex') dexMap.set(inc.id, String(inc.attributes?.name || inc.id));
  }
  return (json.data || [])
    .map((item) => mapPoolItemToTrending(item, tokenMap, dexMap))
    .filter((x): x is TrendingDepthItem => Boolean(x));
}

export async function fetchJupiterQuote(
  inputMint: string,
  uiAmount: number,
  decimals: number,
  slippageBps = 200,
  takerAddress?: string,
): Promise<JupiterQuoteResponse> {
  if (!Number.isFinite(uiAmount) || uiAmount <= 0) {
    throw new Error('Swap amount must be a finite positive number.');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error('Token decimals must be an integer between 0 and 18.');
  }
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 5000) {
    throw new Error('Slippage must be an integer between 0 and 5000 basis points.');
  }

  const scaledAmount = Math.floor(uiAmount * Math.pow(10, decimals));
  if (!Number.isSafeInteger(scaledAmount) || scaledAmount < 1) {
    throw new Error('Token amount is outside the safely representable range. Reduce the amount or use a token with fewer decimals.');
  }

  const outputMint = inputMint === USDC_MINT ? SOL_MINT : USDC_MINT;
  const rawAmount = BigInt(scaledAmount);
  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount: rawAmount.toString(),
    slippageBps: String(slippageBps),
  });
  if (takerAddress) params.set('taker', takerAddress);

  const res = await fetch(`/api/quote?${params.toString()}`);
  const json = await readJsonResponse<Record<string, unknown>>(res, 'Jupiter order endpoint');
  if (!res.ok || json.error) {
    throw new Error(String(json.error || `Jupiter order failed (${res.status})`));
  }
  return json as JupiterQuoteResponse;
}

/**
 * Deterministic Benchmark Scenario — strictly for testing Egress math & visualizations
 * when no COINGECKO_API_KEY is configured in the container. Explicitly flagged in UI.
 */
export const BENCHMARK_HOLDINGS: HoldingInput[] = [
  {
    mint: SOL_MINT,
    symbol: 'SOL',
    name: 'Solana (Native)',
    decimals: 9,
    amount: 42.5,
    priceUsd: 185.4,
    isNativeSol: true,
    fdvUsd: 108_000_000_000,
    pools: [
      {
        address: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE',
        name: 'SOL / USDC Whirlpool',
        dexId: 'orca',
        model: 'CLMM',
        tvlUsd: 38_400_000,
        vol24hUsd: 92_000_000,
        feeRate: 0.0004,
        buys24h: 18240,
        sells24h: 17910,
        priceChange24h: 3.2,
        fdvUsd: 108_000_000_000,
        poolCreatedAt: '2023-04-12T00:00:00Z',
      },
      {
        address: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
        name: 'SOL / USDC Raydium',
        dexId: 'raydium',
        model: 'AMM',
        tvlUsd: 21_500_000,
        vol24hUsd: 44_000_000,
        feeRate: 0.0025,
        buys24h: 9810,
        sells24h: 9640,
        priceChange24h: 3.1,
        fdvUsd: 108_000_000_000,
        poolCreatedAt: '2022-01-10T00:00:00Z',
      },
    ],
  },
  {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: 'JUP',
    name: 'Jupiter',
    decimals: 6,
    amount: 18500,
    priceUsd: 0.94,
    fdvUsd: 9_400_000_000,
    pools: [
      {
        address: '2QdhepnKRTLjjSqPL1PtKNwqrUkoLee5Gqs8bvZhRdMv',
        name: 'JUP / USDC DLMM',
        dexId: 'meteora',
        model: 'CLMM',
        tvlUsd: 3_200_000,
        vol24hUsd: 5_800_000,
        feeRate: 0.002,
        buys24h: 4120,
        sells24h: 3890,
        priceChange24h: -1.4,
        fdvUsd: 9_400_000_000,
        poolCreatedAt: '2024-01-31T00:00:00Z',
      },
      {
        address: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
        name: 'JUP / SOL Raydium',
        dexId: 'raydium',
        model: 'AMM',
        tvlUsd: 1_150_000,
        vol24hUsd: 1_900_000,
        feeRate: 0.0025,
        buys24h: 1940,
        sells24h: 2110,
        priceChange24h: -1.6,
        fdvUsd: 9_400_000_000,
        poolCreatedAt: '2024-02-04T00:00:00Z',
      },
    ],
  },
  {
    mint: 'NVDAxBenchmarkTokenizedEquity11111111111111',
    symbol: 'NVDAx',
    name: 'NVIDIA Tokenized Equity (Solana)',
    decimals: 8,
    amount: 140,
    priceUsd: 138.5,
    fdvUsd: 42_000_000,
    pools: [
      {
        address: 'NvdaxPoolOrca11111111111111111111111111111',
        name: 'NVDAx / USDC Whirlpool',
        dexId: 'orca',
        model: 'CLMM',
        tvlUsd: 265_000,
        vol24hUsd: 190_000,
        feeRate: 0.002,
        buys24h: 210,
        sells24h: 195,
        priceChange24h: 1.8,
        fdvUsd: 42_000_000,
        poolCreatedAt: '2025-08-14T00:00:00Z',
      },
      {
        address: 'NvdaxPoolRay111111111111111111111111111111',
        name: 'NVDAx / SOL Raydium',
        dexId: 'raydium',
        model: 'AMM',
        tvlUsd: 118_000,
        vol24hUsd: 64_000,
        feeRate: 0.0025,
        buys24h: 92,
        sells24h: 108,
        priceChange24h: 1.5,
        fdvUsd: 42_000_000,
        poolCreatedAt: '2025-09-02T00:00:00Z',
      },
    ],
  },
  {
    mint: 'MicroTailToken11111111111111111111111111111',
    symbol: 'DRIFT-TAIL',
    name: 'Long-Tail Microcap Position',
    decimals: 6,
    amount: 2_400_000,
    priceUsd: 0.0085,
    fdvUsd: 8_500_000,
    pools: [
      {
        address: 'MicroPool111111111111111111111111111111111',
        name: 'DRIFT-TAIL / SOL PumpSwap',
        dexId: 'pumpswap',
        model: 'AMM',
        tvlUsd: 62_000,
        vol24hUsd: 14_500,
        feeRate: 0.0025,
        buys24h: 112,
        sells24h: 238,
        priceChange24h: -18.4,
        fdvUsd: 8_500_000,
        poolCreatedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      },
    ],
  },
  {
    mint: 'UnlistedVestingToken11111111111111111111111',
    symbol: 'SHADOW',
    name: 'Unpooled Token Account',
    decimals: 6,
    amount: 50_000,
    priceUsd: null,
    pools: [],
  },
];
