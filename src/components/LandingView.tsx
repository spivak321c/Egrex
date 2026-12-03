import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { BENCHMARK_HOLDINGS } from '../lib/api.ts';
import { buildTranchePlan, singlePoolProceeds, solveMultiPoolSplit } from '../lib/egressMath.ts';
import { formatUsd } from '../lib/format.ts';

interface LandingViewProps {
  onAuditWallet: (address: string) => void;
  onLoadBenchmark: () => void;
  onOpenSizer: () => void;
  onOpenRadar: () => void;
}

const DEMO_SIZES = [5_000, 25_000, 100_000] as const;

export function LandingView({
  onAuditWallet,
  onLoadBenchmark,
  onOpenSizer,
  onOpenRadar,
}: LandingViewProps) {
  const [selectedAssetIdx, setSelectedAssetIdx] = useState<1 | 2 | 3>(2); // 1=JUP, 2=NVDAx, 3=DRIFT-TAIL
  const [simSizeUsd, setSimSizeUsd] = useState<number>(25_000);
  const [quickWallet, setQuickWallet] = useState('');

  const asset = BENCHMARK_HOLDINGS[selectedAssetIdx];
  const topPool = asset.pools[0];
  const singleProceeds = singlePoolProceeds(simSizeUsd, topPool.tvlUsd, topPool.model, topPool.feeRate);
  const { totalProceedsUsd: splitProceeds, allocations } = solveMultiPoolSplit(simSizeUsd, asset.pools);
  const tranche = buildTranchePlan(simSizeUsd, asset.pools, 0.02);
  const splitSaved = Math.max(0, splitProceeds - singleProceeds);
  const splitLossPct = simSizeUsd > 0 ? ((simSizeUsd - splitProceeds) / simSizeUsd) * 100 : 0;

  return (
    <div className="space-y-20 pb-10">
      {/* 1. HERO SPLIT: Proposition + Embedded Interactive Exit Simulator */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch pt-4">
        <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
          <div className="space-y-5">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              <span>Solana Execution Terminal</span>
              <span aria-hidden="true" className="mx-2">·</span>
              <span>CoinGecko Onchain Liquidity</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.04] text-slate-900 dark:text-slate-100 text-balance">
              Know your true exit before the market moves.
            </h1>

            <p className="text-base text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              Solana wallets multiply spot price by balance. In long-tail tokens and tokenized
              equities, that figure cannot be realized. Egress prices every holding against actual
              multi-pool depth, computes optimal split routes, and cross-checks live Jupiter quotes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onLoadBenchmark}
              className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-md bg-teal-600 hover:bg-teal-500 text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Inspect Benchmark Audit <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenRadar}
              className="px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
            >
              Explore Depth Radar
            </button>
          </div>
        </div>

        {/* Interactive Live Exit Simulator Widget */}
        <div className="lg:col-span-6 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Interactive Exit Simulator
              </div>
              <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {asset.symbol} · {asset.pools.length} DEX pool{asset.pools.length > 1 ? 's' : ''}
              </div>
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-md">
              {(
                [
                  [1, 'JUP'],
                  [2, 'NVDAx'],
                  [3, 'Microcap'],
                ] as const
              ).map(([idx, label]) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedAssetIdx(idx)}
                  className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer whitespace-nowrap ${
                    selectedAssetIdx === idx
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Hypothetical Exit Size</span>
              <div className="flex items-center gap-1.5 font-mono">
                {DEMO_SIZES.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setSimSizeUsd(sz)}
                    className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer transition-colors ${
                      simSizeUsd === sz
                        ? 'border-teal-600 text-teal-600 dark:border-teal-400 dark:text-teal-400 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {formatUsd(sz, true)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-2">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Paper Value</div>
                <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatUsd(simSizeUsd)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Single-Pool Dump</div>
                <div className="font-mono text-xl font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
                  {formatUsd(singleProceeds)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Egress Split Route</div>
                <div className="font-mono text-xl font-semibold text-teal-600 dark:text-teal-400 mt-0.5">
                  {formatUsd(splitProceeds)}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="h-2.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-teal-600 dark:bg-teal-400"
                style={{ width: `${Math.max(4, 100 - splitLossPct)}%` }}
              />
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Selling <span className="font-mono text-slate-900 dark:text-slate-100">{formatUsd(simSizeUsd)}</span> of{' '}
              <span className="font-mono text-slate-900 dark:text-slate-100">{asset.symbol}</span>{' '}
              across {allocations.length} pool{allocations.length > 1 ? 's' : ''} returns{' '}
              <span className="font-mono text-teal-600 dark:text-teal-400">{formatUsd(splitProceeds)}</span>{' '}
              (-{splitLossPct.toFixed(1)}% cost)
              {splitSaved >= 1 ? `, recovering ${formatUsd(splitSaved)} over single-pool routing.` : '.'}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-mono text-slate-500 dark:text-slate-400">
              {tranche && tranche.clips > 1
                ? `TWAP plan: ${tranche.clips} clips × ${formatUsd(tranche.clipUsd)}`
                : 'Single clip within 2% impact'}
            </span>
            <button
              type="button"
              onClick={onOpenSizer}
              className="font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Size a custom token →
            </button>
          </div>
        </div>
      </section>

      {/* 2. FULL-WIDTH TECHNICAL SPECIFICATION STRIP */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100">
            SOL · SPL · 2022
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Full native and token-program balance coverage via Solana RPC
          </div>
        </div>
        <div className="p-5">
          <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100">
            6-Pool Split Solver
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Equalizes marginal price impact across Raydium, Orca, and Meteora
          </div>
        </div>
        <div className="p-5">
          <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100">
            35% CLMM Haircut
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Discounts concentrated-liquidity TVL for out-of-range tick risk
          </div>
        </div>
        <div className="p-5">
          <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100">
            Jupiter Quote Parity
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Cross-check mathematical estimates against live executable routes
          </div>
        </div>
      </section>

      {/* 3. ASYMMETRIC CAPABILITY GRID */}
      <section className="space-y-6">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Execution infrastructure built for thin markets
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Designed around Solana&apos;s Perps and Onchain Trading thesis: accurate price discovery
            and non-custodial execution where spot aggregators hide slippage.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 space-y-4">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              01. Wallet Exit Audit
            </div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Mark every holding to realizable exit cash, not last trade
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Connect Phantom, Solflare, or Backpack—or paste any address read-only. Egress queries
              every pool indexed by CoinGecko, highlights single-pool rug traps and sell-flow
              imbalances, and exports a full CSV risk report for traders and DAOs.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onLoadBenchmark}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Open Benchmark Wallet Audit →
              </button>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 space-y-4">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              02. Pre-Trade Sizer
            </div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Size entries by round-trip friction
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Check 24h OHLCV ranges and recent swap sizes before committing capital so your entry
              never exceeds the pool&apos;s capacity to let you out.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenSizer}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Open Pre-Trade Sizer →
              </button>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 space-y-4">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              03. Depth Radar
            </div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Filter traps from tradeable venues
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Ranks live CoinGecko trending Solana pools by actual $10k exit slippage and 2% safe
              clip size instead of vanity 24h percentage pumps.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenRadar}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Scan Live Depth Radar →
              </button>
            </div>
          </div>

          <div className="lg:col-span-2 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 space-y-4">
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
              04. Direct Non-Custodial Execution
            </div>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Verify live Jupiter quotes and sign from your browser wallet
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every position inspector compares theoretical split-route math against a live
              executable Jupiter quote, shows exact route hops and slippage, and builds an unsigned
              transaction for local wallet signing.
            </p>
          </div>
        </div>
      </section>

      {/* 4. DIRECT CONVERSION BAR */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Audit a Solana wallet right now
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Read-only RPC lookup across native SOL, SPL, and Token-2022 balances.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (quickWallet.trim()) onAuditWallet(quickWallet.trim());
          }}
          className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto md:min-w-[420px]"
        >
          <input
            type="text"
            value={quickWallet}
            onChange={(e) => setQuickWallet(e.target.value)}
            placeholder="Paste Solana address…"
            aria-label="Solana wallet address"
            className="flex-1 px-3.5 py-2.5 text-sm font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090B0F] text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!quickWallet.trim()}
            className="px-5 py-2.5 text-sm font-semibold rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            Run Audit
          </button>
        </form>
      </section>
    </div>
  );
}
