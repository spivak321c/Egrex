import { useEffect, useState } from 'react';
import { RefreshCw, ArrowRight } from 'lucide-react';
import { BENCHMARK_HOLDINGS, fetchTrendingSolanaPools } from '../lib/api.ts';
import { classifyVerdict, safeClipSize, singlePoolProceeds } from '../lib/egressMath.ts';
import { formatPct, formatPrice, formatUsd } from '../lib/format.ts';
import type { TrendingDepthItem } from '../lib/types.ts';

interface DepthRadarViewProps {
  coingeckoConfigured: boolean;
  onInspectMint: (mint: string) => void;
}

function buildBenchmarkRadar(): TrendingDepthItem[] {
  return BENCHMARK_HOLDINGS.filter((h) => h.pools.length > 0 && h.priceUsd).map((h) => {
    const p = h.pools[0];
    const proceeds10k = singlePoolProceeds(10_000, p.tvlUsd, p.model, p.feeRate);
    const slippage10kPct = Math.max(0, (1 - proceeds10k / 10_000) * 100);
    const safeClipUsd = safeClipSize(p.tvlUsd, p.model, 0.02);
    const days10k = p.vol24hUsd > 0 ? 10_000 / (p.vol24hUsd * 0.1) : Infinity;
    return {
      mint: h.mint,
      symbol: h.symbol,
      name: h.name || h.symbol,
      poolAddress: p.address,
      dexId: p.dexId,
      model: p.model,
      priceUsd: h.priceUsd || 0,
      tvlUsd: p.tvlUsd,
      vol24hUsd: p.vol24hUsd,
      fdvUsd: h.fdvUsd ?? null,
      buys24h: p.buys24h,
      sells24h: p.sells24h,
      priceChange24h: p.priceChange24h,
      slippage10kPct,
      safeClipUsd,
      tvlToFdvRatio: h.fdvUsd ? p.tvlUsd / h.fdvUsd : null,
      verdict: classifyVerdict(slippage10kPct / 100, days10k),
    };
  });
}

export function DepthRadarView({ coingeckoConfigured, onInspectMint }: DepthRadarViewProps) {
  const [items, setItems] = useState<TrendingDepthItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBenchmark, setIsBenchmark] = useState(false);

  const loadTrending = async () => {
    setLoading(true);
    setError(null);
    setIsBenchmark(false);
    try {
      const data = await fetchTrendingSolanaPools();
      setItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CoinGecko trending pools');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (coingeckoConfigured) {
      loadTrending();
    } else {
      setItems(buildBenchmarkRadar());
      setIsBenchmark(true);
    }
  }, [coingeckoConfigured]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            Long-Tail Execution Depth Radar
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Live Solana pools ranked by actual execution capacity—spot which trending tokens can
            absorb a $10,000 exit versus thin liquidity traps.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadTrending}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Live Pools
          </button>
        </div>
      </div>

      {isBenchmark && (
        <div className="p-3.5 text-xs rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200">
          <strong>Benchmark Radar Active:</strong> Set COINGECKO_API_KEY in .env to stream live
          Solana trending pools directly from CoinGecko.
        </div>
      )}

      {error && (
        <div className="p-3.5 text-sm rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Token / Primary DEX</th>
              <th className="py-3 px-3 font-medium text-right">Price</th>
              <th className="py-3 px-3 font-medium text-right">Pool TVL</th>
              <th className="py-3 px-3 font-medium text-right">24h Vol</th>
              <th className="py-3 px-3 font-medium text-right">$10k Exit Slippage</th>
              <th className="py-3 px-3 font-medium text-right">2% Safe Clip</th>
              <th className="py-3 px-3 font-medium text-right">24h Buy / Sell</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => {
              const totalTx = item.buys24h + item.sells24h;
              const buyRatio = totalTx > 0 ? (item.buys24h / totalTx) * 100 : 50;
              return (
                <tr
                  key={item.poolAddress}
                  className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.symbol}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {item.dexId} · {item.model}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs text-slate-900 dark:text-slate-100">
                    {formatPrice(item.priceUsd)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-900 dark:text-slate-100">
                    {formatUsd(item.tvlUsd, true)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-400">
                    {formatUsd(item.vol24hUsd, true)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono font-semibold ${
                      item.slippage10kPct >= 10
                        ? 'text-rose-700 dark:text-rose-400'
                        : item.slippage10kPct >= 2
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-teal-700 dark:text-teal-400'
                    }`}
                  >
                    -{formatPct(item.slippage10kPct)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-900 dark:text-slate-100">
                    {formatUsd(item.safeClipUsd, true)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400">
                    {buyRatio.toFixed(0)}% / {(100 - buyRatio).toFixed(0)}%
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onInspectMint(item.mint)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Size Exit <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
