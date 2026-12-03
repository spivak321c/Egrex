export function MethodologyView() {
  return (
    <div className="max-w-3xl space-y-8">
      <section className="space-y-2">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          Transparent Execution Math &amp; Honest Limits
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Egress is built around one principle: the numbers must be right, and the risk must be
          visible. Every estimate exposes the underlying pool assumptions and cross-checks against
          live Jupiter aggregator quotes.
        </p>
      </section>

      <section className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] divide-y divide-slate-200 dark:divide-slate-800">
        <div className="p-5 space-y-1.5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            01. AMM vs. Concentrated Liquidity (CLMM) Depth
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Standard constant-product pools (Raydium AMM, PumpSwap) hold half of TVL on each side
            (<span className="font-mono">s = TVL / 2</span>). Concentrated-liquidity pools (Orca
            Whirlpools, Raydium CLMM, Meteora DLMM) pack liquidity around spot ticks, meaning raw
            TVL overstates deep exit depth. Egress discounts CLMM effective reserve by 35% for
            full-size exits and surfaces a visible risk warning.
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            02. Multi-Pool Lagrange Split Optimizer
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Rather than assuming your entire position dumps into one pool, Egress solves for equal
            marginal execution price across up to six CoinGecko-indexed pools for each mint,
            showing both naive single-pool proceeds and optimal split-route recovery.
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            03. TWAP Participation &amp; Live Jupiter Verification
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Safe single-clip size caps price impact at 2%. Time-to-exit assumes you absorb no more
            than 10% of 24-hour pool volume per day. Whenever live market quotes are available, you
            can cross-check the mathematical model against a real executable Jupiter quote.
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            04. Solana Request for Startups Alignment
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Built for Solana&apos;s <strong className="text-slate-900 dark:text-slate-100">Perps and Onchain Trading</strong> thesis:
            bringing institutional-grade price discovery, liquidity-aware sizing, and non-custodial
            split execution to Solana&apos;s underserved long-tail spot and tokenized equity markets.
          </p>
        </div>
      </section>
    </div>
  );
}
