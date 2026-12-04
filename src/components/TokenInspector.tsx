import { useEffect, useState } from 'react';
import { X, ArrowUpRight, RefreshCw, AlertTriangle, ShieldCheck, ExternalLink } from 'lucide-react';
import type { AnalyzedHolding, JupiterQuoteResponse, PoolSnapshot } from '../lib/types.ts';
import { ImpactChart } from './ImpactChart.tsx';
import { CopyAddress } from './CopyAddress.tsx';
import { VersionedTransaction } from '@solana/web3.js';
import { fetchJupiterQuote, fetchTokenPools, getWalletProvider, readJsonResponse, USDC_MINT } from '../lib/api.ts';
import {
  formatDays,
  formatPct,
  formatPrice,
  formatTokens,
  formatUsd,
  shortAddr,
} from '../lib/format.ts';
import { buildTranchePlan, solveMultiPoolSplit } from '../lib/egressMath.ts';

interface TokenInspectorProps {
  holding: AnalyzedHolding | null;
  connectedWallet: string | null;
  isBenchmark: boolean;
  onClose: () => void;
}

type SwapStage = 'idle' | 'quoted' | 'building' | 'signing' | 'submitted' | 'error';

export function TokenInspector({
  holding,
  connectedWallet,
  isBenchmark,
  onClose,
}: TokenInspectorProps) {
  const [deepPools, setDeepPools] = useState<PoolSnapshot[] | null>(null);
  const [loadingPools, setLoadingPools] = useState(false);
  const [maxImpactPct, setMaxImpactPct] = useState(2);
  const [quote, setQuote] = useState<JupiterQuoteResponse | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [swapStage, setSwapStage] = useState<SwapStage>('idle');
  const [txSig, setTxSig] = useState<string | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  useEffect(() => {
    if (!holding) return;
    setDeepPools(null);
    setQuote(null);
    setQuoteError(null);
    setSwapStage('idle');
    setTxSig(null);
    setExecError(null);

    if (isBenchmark) return;

    let cancelled = false;
    setLoadingPools(true);
    fetchTokenPools(holding.mint)
      .then((pools) => {
        if (!cancelled && pools.length > 0) {
          setDeepPools(pools);
        }
      })
      .catch(() => {
        // Retain initial top_pools snapshot if extended pool query fails
      })
      .finally(() => {
        if (!cancelled) setLoadingPools(false);
      });

    return () => {
      cancelled = true;
    };
  }, [holding?.mint, isBenchmark]);

  if (!holding) return null;

  const activePools = deepPools && deepPools.length > 0 ? deepPools : holding.pools;
  const splitRes = solveMultiPoolSplit(holding.paperValueUsd, activePools);
  const tranchePlan = buildTranchePlan(holding.paperValueUsd, activePools, maxImpactPct / 100);

  const handleVerifyJupiter = async () => {
    setLoadingQuote(true);
    setQuoteError(null);
    setExecError(null);
    setTxSig(null);
    try {
      const q = await fetchJupiterQuote(
        holding.mint,
        holding.amount,
        holding.decimals,
        Math.round(maxImpactPct * 100),
        connectedWallet ?? undefined,
      );
      setQuote(q);
      if (connectedWallet && !q.transaction) {
        setQuoteError(
          q.errorMessage ||
          (typeof q.errorCode === 'number'
            ? 'Jupiter could not build this order (error ' + q.errorCode + '). Try a smaller amount or a different route.'
            : 'Jupiter returned a price quote but no executable transaction.')
        );
      }
      setSwapStage('quoted');
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : 'Jupiter quote unavailable');
      setSwapStage('idle');
    } finally {
      setLoadingQuote(false);
    }
  };

  const handleBuildAndSignSwap = async () => {
    if (!quote || !connectedWallet) return;
    const provider = getWalletProvider();
    if (!provider || !provider.signTransaction) {
      setSwapStage('error');
      setExecError('This wallet does not expose signTransaction. Use Phantom, Solflare, or Backpack with transaction-signing support.');
      return;
    }
    if (!quote.transaction || !quote.requestId) {
      setSwapStage('error');
      setExecError('This is a quote-only response. Verify the quote again after connecting your wallet so Jupiter can build an order for your address.');
      return;
    }
    setSwapStage('building');
    setExecError(null);
    try {
      const bytes = Uint8Array.from(atob(quote.transaction), (c) => c.charCodeAt(0));
      let tx: VersionedTransaction;
      try {
        tx = VersionedTransaction.deserialize(bytes);
      } catch (err) {
        throw new Error('Jupiter returned a transaction this app could not decode: ' + (err instanceof Error ? err.message : String(err)));
      }

      setSwapStage('signing');
      const signed = await provider.signTransaction(tx) as { serialize?: () => Uint8Array } | null | undefined;
      if (!signed || typeof signed.serialize !== 'function') {
        throw new Error('The wallet did not return a serialized signed transaction. Reconnect the wallet and try again.');
      }
      const signedBytes = signed.serialize();
      if (!(signedBytes instanceof Uint8Array) || signedBytes.length === 0) {
        throw new Error('The wallet returned an empty signed transaction.');
      }
      const signedTransaction = btoa(Array.from(signedBytes, (byte) => String.fromCharCode(byte)).join(''));
      const res = await fetch('/api/execute', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          signedTransaction,
          requestId: quote.requestId,
          lastValidBlockHeight: quote.lastValidBlockHeight,
        }),
      });
      const result = await readJsonResponse<Record<string, unknown>>(res, 'Jupiter execute endpoint');
      const executionError =
        typeof result.error === 'string'
          ? result.error
          : typeof result.errorMessage === 'string'
            ? result.errorMessage
            : null;
      if (!res.ok || result.status !== 'Success' || typeof result.signature !== 'string' || !result.signature) {
        throw new Error(
          executionError ||
            ('Jupiter execution failed (' + res.status + ', code ' + String(result.code ?? 'unknown') + ').')
        );
      }
      setTxSig(result.signature);
      setSwapStage('submitted');
    } catch (err) {
      setSwapStage('error');
      setExecError(err instanceof Error ? err.message : 'Wallet signing or Jupiter execution failed');
    }
  };

  const jupOutUsd =
    quote && quote.outputMint === USDC_MINT ? Number(quote.outAmount) / 1e6 : null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-label={`${holding.symbol} exit execution details`}
    >
      <div className="w-full max-w-2xl h-full overflow-y-auto bg-white dark:bg-[#0F131A] border-l border-slate-200 dark:border-slate-800 p-6 space-y-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
              <CopyAddress value={holding.mint} head={6} tail={4} />
              <span aria-hidden="true">·</span>
              <span>Price {formatPrice(holding.priceUsd)}</span>
              <span aria-hidden="true">·</span>
              <span>{activePools.length} active pools</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
              {holding.symbol} — {holding.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Paper Value</div>
            <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {formatUsd(holding.paperValueUsd)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Split-Route Exit</div>
            <div className="font-mono text-lg font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
              {formatUsd(splitRes.totalProceedsUsd)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Split Savings</div>
            <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              +
              {formatUsd(
                Math.max(0, splitRes.totalProceedsUsd - (holding.singlePoolProceedsUsd || 0)),
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">10% ADV Exit</div>
            <div className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {formatDays(holding.daysToExit)}
            </div>
          </div>
        </div>

        <ImpactChart
          points={holding.impactCurve}
          positionUsd={holding.paperValueUsd}
          safeClipUsd={holding.safeClipUsd}
        />

        {holding.riskFlags.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Visible Risk Diagnostics
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
              {holding.riskFlags.map((flag) => (
                <div key={flag.code} className="px-4 py-3 flex items-start gap-3 text-sm">
                  <AlertTriangle
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      flag.severity === 'high'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {flag.label}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {flag.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tranchePlan && (
          <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  TWAP Tranche Schedule
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Split execution into clips capped at {maxImpactPct}% price impact per tranche.
                </p>
              </div>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-md">
                {[0.5, 1, 2, 5].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setMaxImpactPct(pct)}
                    className={`px-2.5 py-1 text-xs font-mono rounded cursor-pointer transition-colors ${
                      maxImpactPct === pct
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 text-sm">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Tranches</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {tranchePlan.clips} clips
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Clip Size</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatUsd(tranchePlan.clipUsd)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Cadence</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {tranchePlan.clips === 1
                    ? 'Immediate'
                    : `Every ${tranchePlan.intervalHours < 1 ? `${Math.round(tranchePlan.intervalHours * 60)}m` : `${tranchePlan.intervalHours.toFixed(1)}h`}`}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Est. Recovery</div>
                <div className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                  {formatUsd(tranchePlan.estimatedProceedsUsd)} (
                  {tranchePlan.estimatedHaircutPct.toFixed(1)}% cost)
                </div>
              </div>
            </div>
          </section>
        )}

        <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-md p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Jupiter Route Verification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cross-check CoinGecko pool math against real executable Jupiter aggregator routing.
              </p>
            </div>
            <button
              type="button"
              onClick={handleVerifyJupiter}
              disabled={loadingQuote || isBenchmark}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingQuote ? 'animate-spin' : ''}`} />
              {isBenchmark ? 'Live Quotes Disabled in Benchmark' : 'Verify Live Quote'}
            </button>
          </div>

          {quoteError && <p className="text-xs text-rose-600 dark:text-rose-400">{quoteError}</p>}

          {quote && (
            <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#090B0F] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                <strong>Execution Preview:</strong> Swap{' '}
                <span className="font-mono text-slate-900 dark:text-slate-100">
                  {formatTokens(holding.amount)} {holding.symbol}
                </span>{' '}
                for approximately{' '}
                <span className="font-mono text-teal-700 dark:text-teal-400">
                  {jupOutUsd !== null ? `${formatUsd(jupOutUsd)} USDC` : `${quote.outAmount} units`}
                </span>{' '}
                ({Number(quote.priceImpact ?? (Number(quote.priceImpactPct) * 100)).toFixed(2)}% quoted impact,{' '}
                {((quote.slippageBps ?? 0) / 100).toFixed(1)}% max slippage).
              </div>

              <div className="grid grid-cols-3 gap-4 text-xs font-mono">
                <div className={swapStage !== 'idle' ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}>
                  1. Quote Verified
                </div>
                <div
                  className={
                    swapStage === 'building' || swapStage === 'signing' || swapStage === 'submitted'
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-slate-400'
                  }
                >
                  2. {swapStage === 'signing' ? 'Awaiting Signature' : 'Tx Prepared'}
                </div>
                <div className={swapStage === 'submitted' ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}>
                  3. Broadcast Onchain
                </div>
              </div>

              {connectedWallet && (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    Signer: {shortAddr(connectedWallet)}
                  </span>
                  <button
                    type="button"
                    onClick={handleBuildAndSignSwap}
                    disabled={swapStage === 'building' || swapStage === 'signing' || !quote.transaction || !quote.requestId}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-teal-600 text-white hover:bg-teal-500 disabled:opacity-50 cursor-pointer"
                  >
                    {swapStage === 'signing' ? 'Check Wallet…' : 'Execute Exit Swap'}{' '}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {txSig && (
                <div className="flex items-center justify-between text-xs font-mono text-teal-700 dark:text-teal-400">
                  <span>Confirmed: {shortAddr(txSig, 8, 8)}</span>
                  <a
                    href={`https://solscan.io/tx/${txSig}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline"
                  >
                    View on Solscan <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {execError && (
                <p className="text-xs font-mono text-rose-600 dark:text-rose-400">{execError}</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pool Fragmentation &amp; Optimal Split Allocation
            </h3>
            {loadingPools && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Loading extended pools…
              </span>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3 font-medium">DEX / Pool</th>
                  <th className="py-2.5 px-3 font-medium">Model</th>
                  <th className="py-2.5 px-3 font-medium text-right">TVL</th>
                  <th className="py-2.5 px-3 font-medium text-right">24h Vol</th>
                  <th className="py-2.5 px-3 font-medium text-right">Optimal Split</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {activePools.map((pool) => {
                  const alloc = splitRes.allocations.find((a) => a.poolAddress === pool.address);
                  return (
                    <tr key={pool.address} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {pool.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                          <span>{pool.dexId} ·</span>
                          <CopyAddress value={pool.address} head={4} tail={4} className="text-[11px]" />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 dark:text-slate-300">
                        {pool.model}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-900 dark:text-slate-100">
                        {formatUsd(pool.tvlUsd, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600 dark:text-slate-400">
                        {formatUsd(pool.vol24hUsd, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-teal-700 dark:text-teal-400">
                        {alloc
                          ? `${formatPct(alloc.sharePct, 0)} (${formatUsd(alloc.sellUsd, true)})`
                          : '0%'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
