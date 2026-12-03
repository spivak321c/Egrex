import { useEffect, useState } from 'react';
import { Search, RefreshCw } from 'lucide-react';
import {
  BENCHMARK_HOLDINGS,
  enrichHoldings,
  fetchJupiterQuote,
  fetchPoolOhlcv,
  fetchPoolTrades,
  fetchTokenPools,
  searchSolanaPools,
  USDC_MINT,
} from '../lib/api.ts';
import { analyzeHolding, buildTranchePlan } from '../lib/egressMath.ts';
import { formatDays, formatPct, formatPrice, formatUsd, shortAddr } from '../lib/format.ts';
import type {
  AnalyzedHolding,
  JupiterQuoteResponse,
  OhlcvCandle,
  PoolTrade,
  TrendingDepthItem,
} from '../lib/types.ts';
import { ImpactChart } from './ImpactChart.tsx';

interface PreTradeSizerViewProps {
  initialMint: string | null;
  coingeckoConfigured: boolean;
}

export function PreTradeSizerView({ initialMint, coingeckoConfigured }: PreTradeSizerViewProps) {
  const [query, setQuery] = useState(initialMint || '');
  const [sizeUsdInput, setSizeUsdInput] = useState('5000');
  const [maxImpactPct, setMaxImpactPct] = useState(2);
  const [searchResults, setSearchResults] = useState<TrendingDepthItem[]>([]);
  const [analyzed, setAnalyzed] = useState<AnalyzedHolding | null>(null);
  const [ohlcv, setOhlcv] = useState<OhlcvCandle[]>([]);
  const [trades, setTrades] = useState<PoolTrade[]>([]);
  const [quote, setQuote] = useState<JupiterQuoteResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBenchmark, setIsBenchmark] = useState(false);

  const inspectMint = async (mint: string, usdAmount: number) => {
    setLoading(true);
    setError(null);
    setQuote(null);
    setIsBenchmark(false);
    try {
      const [enriched] = await enrichHoldings([
        { mint, amount: 1, decimals: 6 },
      ]);
      if (!enriched || !(enriched.priceUsd && enriched.priceUsd > 0)) {
        throw new Error('Token found, but CoinGecko has no active spot price for this mint.');
      }
      const extPools = await fetchTokenPools(mint).catch(() => enriched.pools);
      const pools = extPools.length > 0 ? extPools : enriched.pools;
      const tokenAmount = usdAmount / enriched.priceUsd;
      const result = analyzeHolding(
        {
          ...enriched,
          amount: tokenAmount,
          pools,
        },
        maxImpactPct / 100,
      );
      setAnalyzed(result);

      if (pools[0]) {
        const [candles, recentTrades] = await Promise.all([
          fetchPoolOhlcv(pools[0].address).catch(() => []),
          fetchPoolTrades(pools[0].address).catch(() => []),
        ]);
        setOhlcv(candles);
        setTrades(recentTrades);
      } else {
        setOhlcv([]);
        setTrades([]);
      }

      fetchJupiterQuote(mint, tokenAmount, enriched.decimals, Math.round(maxImpactPct * 100))
        .then(setQuote)
        .catch(() => setQuote(null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze mint');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialMint) {
      setQuery(initialMint);
      const usdVal = Number(sizeUsdInput) || 5000;
      inspectMint(initialMint, usdVal);
    }
  }, [initialMint]);

  const handleSearchOrInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    const usdVal = Number(sizeUsdInput);
    if (!trimmed || !(usdVal > 0)) {
      setError('Enter a token symbol or Solana mint address and a positive USD size.');
      return;
    }
    setSearchResults([]);
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      await inspectMint(trimmed, usdVal);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const hits = await searchSolanaPools(trimmed);
      if (hits.length === 0) {
        setError(`No Solana pools matched "${trimmed}". Try pasting the exact mint address.`);
      } else if (hits.length === 1) {
        setQuery(hits[0].mint);
        await inspectMint(hits[0].mint, usdVal);
      } else {
        setSearchResults(hits.slice(0, 6));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadBenchmark = () => {
    const sample = BENCHMARK_HOLDINGS[2]; // NVDAx tokenized equity
    const usdVal = Number(sizeUsdInput) || 5000;
    const price = sample.priceUsd || 100;
    setQuery(sample.mint);
    setSearchResults([]);
    setError(null);
    setQuote(null);
    setIsBenchmark(true);
    setAnalyzed(
      analyzeHolding(
        {
          ...sample,
          amount: usdVal / price,
        },
        maxImpactPct / 100,
      ),
    );
    setOhlcv([]);
    setTrades([]);
  };

  const sizeUsd = Number(sizeUsdInput) || 0;
  const tranche = analyzed
    ? buildTranchePlan(analyzed.paperValueUsd, analyzed.pools, maxImpactPct / 100)
    : null;

  const entryAndExitCostUsd =
    analyzed && analyzed.splitProceedsUsd !== null
      ? Math.max(0, (analyzed.paperValueUsd - analyzed.splitProceedsUsd) * 2)
      : null;

  const largestRecentTrade = trades.reduce((m, t) => Math.max(m, t.volumeUsd), 0);
  const ohlcvHigh = ohlcv.reduce((m, c) => Math.max(m, c.high), 0);
  const ohlcvLow = ohlcv.reduce((m, c) => (c.low > 0 && (m === 0 || c.low < m) ? c.low : m), 0);

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            Size a position by its exit before you buy
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Search any Solana token or paste a mint address. See round-trip friction, maximum clip
            under your impact budget, and how your order compares to actual recent pool trades.
          </p>
        </div>

        <form onSubmit={handleSearchOrInspect} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Token symbol (e.g. JUP, NVDAx) or mint address"
              aria-label="Token symbol or mint address"
              className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2">
            <input
              type="number"
              min="1"
              step="any"
              value={sizeUsdInput}
              onChange={(e) => setSizeUsdInput(e.target.value)}
              placeholder="Size USD"
              aria-label="Intended position size in USD"
              className="w-full px-3.5 py-2.5 text-sm font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2 flex items-center bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-md">
            {[1, 2, 5].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setMaxImpactPct(pct)}
                className={`flex-1 py-1.5 text-xs font-mono rounded cursor-pointer transition-colors ${
                  maxImpactPct === pct
                    ? 'bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100 font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>

          <div className="md:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2.5 text-sm font-semibold rounded-md bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {loading ? 'Sizing…' : 'Check Exit'}
            </button>
            {!coingeckoConfigured && (
              <button
                type="button"
                onClick={handleLoadBenchmark}
                className="px-3 py-2.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap"
              >
                Sample
              </button>
            )}
          </div>
        </form>

        {error && (
          <div className="p-3.5 text-sm rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300">
            {error}
          </div>
        )}

        {searchResults.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] divide-y divide-slate-200 dark:divide-slate-800">
            {searchResults.map((hit) => (
              <button
                key={hit.poolAddress}
                type="button"
                onClick={() => {
                  setQuery(hit.mint);
                  setSearchResults([]);
                  inspectMint(hit.mint, sizeUsd || 5000);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {hit.symbol} · {hit.name}
                  </div>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {hit.dexId} · {shortAddr(hit.mint, 6, 6)}
                  </div>
                </div>
                <div className="text-right font-mono text-xs">
                  <div className="text-slate-900 dark:text-slate-100">
                    TVL {formatUsd(hit.tvlUsd, true)}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    2% clip {formatUsd(hit.safeClipUsd, true)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {isBenchmark && analyzed && (
        <div className="p-3.5 text-xs rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200">
          <strong>Benchmark Token Active:</strong> Deterministic NVDAx tokenized equity liquidity profile.
        </div>
      )}

      {analyzed && (
        <div className="space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-5 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <span className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  {analyzed.symbol}
                </span>
                <span className="text-sm text-slate-500 dark:text-slate-400 ml-2">
                  {analyzed.name} · {formatPrice(analyzed.priceUsd)}
                </span>
              </div>
              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                Total Observed Pool TVL {formatUsd(analyzed.totalTvlUsd, true)} · 24h Vol{' '}
                {formatUsd(analyzed.totalVol24hUsd, true)}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Immediate Exit Return
                </div>
                <div className="font-mono text-2xl font-semibold text-teal-700 dark:text-teal-400 mt-1">
                  {analyzed.splitProceedsUsd !== null
                    ? formatUsd(analyzed.splitProceedsUsd)
                    : 'No pool'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Est. Round-Trip Cost
                </div>
                <div className="font-mono text-2xl font-semibold text-rose-700 dark:text-rose-400 mt-1">
                  {entryAndExitCostUsd !== null ? `-${formatUsd(entryAndExitCostUsd)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Max Clip ({maxImpactPct}% Impact)
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {formatUsd(analyzed.safeClipUsd)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Exit Horizon (10% ADV)
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {formatDays(analyzed.daysToExit)}
                </div>
              </div>
            </div>

            {tranche && tranche.clips > 1 && (
              <div className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
                To hold slippage under {maxImpactPct}%, split a {formatUsd(sizeUsd)} exit into{' '}
                <strong className="text-slate-900 dark:text-slate-100 font-mono">
                  {tranche.clips} tranches of {formatUsd(tranche.clipUsd)}
                </strong>{' '}
                spaced over{' '}
                <strong className="text-slate-900 dark:text-slate-100 font-mono">
                  {tranche.totalHours.toFixed(1)} hours
                </strong>
                .
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-5">
              <ImpactChart
                points={analyzed.impactCurve}
                positionUsd={analyzed.paperValueUsd}
                safeClipUsd={analyzed.safeClipUsd}
              />
            </div>

            <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Market Microstructure Check
                </h3>
                {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-400" />}
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">24h OHLCV Price Band</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {ohlcvHigh > 0 ? `${formatPrice(ohlcvLow)} – ${formatPrice(ohlcvHigh)}` : '—'}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">Largest Recent Swap</span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {largestRecentTrade > 0 ? formatUsd(largestRecentTrade) : '—'}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">
                    Your Order / Largest Trade
                  </span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {largestRecentTrade > 0
                      ? `${(sizeUsd / largestRecentTrade).toFixed(1)}x`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Live Jupiter Quote</span>
                  <span className="font-mono text-teal-700 dark:text-teal-400">
                    {quote && quote.outputMint === USDC_MINT
                      ? `${formatUsd(Number(quote.outAmount) / 1e6)} (${formatPct(
                          Number(quote.priceImpactPct) * 100,
                          2,
                        )} impact)`
                      : isBenchmark
                        ? 'Benchmark mode'
                        : 'No live route'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
