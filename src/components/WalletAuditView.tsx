import { useMemo, useState } from 'react';
import { Download, Search, ArrowUpDown, ChevronRight } from 'lucide-react';
import type { AnalyzedHolding, PortfolioAuditResult, Verdict } from '../lib/types.ts';
import { formatDays, formatPct, formatPrice, formatTokens, formatUsd } from '../lib/format.ts';
import { CopyAddress } from './CopyAddress.tsx';

interface WalletAuditViewProps {
  walletInput: string;
  onWalletInputChange: (val: string) => void;
  onRunAudit: (address: string) => void;
  onLoadBenchmark: () => void;
  loading: boolean;
  error: string | null;
  audit: PortfolioAuditResult | null;
  isBenchmark: boolean;
  coingeckoConfigured: boolean;
  serverStatusError: string | null;
  onSelectHolding: (h: AnalyzedHolding) => void;
}

type FilterMode = 'ALL' | 'RISK' | 'LIQUID';
type SortKey = 'loss' | 'paper' | 'haircut' | 'days';

const VERDICT_LABEL: Record<Verdict, { text: string; className: string }> = {
  LIQUID: {
    text: 'Liquid',
    className: 'text-teal-700 dark:text-teal-400',
  },
  THIN: {
    text: 'Thin depth',
    className: 'text-amber-700 dark:text-amber-400',
  },
  ILLIQUID: {
    text: 'Illiquid',
    className: 'text-rose-700 dark:text-rose-400',
  },
  'NO DATA': {
    text: 'No pool data',
    className: 'text-slate-500 dark:text-slate-400',
  },
};

const REFERENCE_PUBLIC_WALLET = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';

export function WalletAuditView({
  walletInput,
  onWalletInputChange,
  onRunAudit,
  onLoadBenchmark,
  loading,
  error,
  audit,
  isBenchmark,
  coingeckoConfigured,
  serverStatusError,
  onSelectHolding,
}: WalletAuditViewProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('loss');

  const filteredRows = useMemo(() => {
    if (!audit) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = audit.rows.filter((row) => {
      if (filterMode === 'RISK' && row.verdict !== 'ILLIQUID' && row.verdict !== 'THIN') {
        return false;
      }
      if (filterMode === 'LIQUID' && row.verdict !== 'LIQUID') {
        return false;
      }
      if (q) {
        return (
          row.symbol.toLowerCase().includes(q) ||
          row.name.toLowerCase().includes(q) ||
          row.mint.toLowerCase().includes(q)
        );
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortKey === 'paper') return b.paperValueUsd - a.paperValueUsd;
      if (sortKey === 'haircut') return (b.haircut ?? -1) - (a.haircut ?? -1);
      if (sortKey === 'days') {
        const da = Number.isFinite(a.daysToExit) ? a.daysToExit : 999999;
        const db = Number.isFinite(b.daysToExit) ? b.daysToExit : 999999;
        return db - da;
      }
      const la = a.splitProceedsUsd !== null ? a.paperValueUsd - a.splitProceedsUsd : -1;
      const lb = b.splitProceedsUsd !== null ? b.paperValueUsd - b.splitProceedsUsd : -1;
      return lb - la;
    });
    return list;
  }, [audit, filterMode, searchQuery, sortKey]);

  const handleExportCsv = () => {
    if (!audit) return;
    const header = [
      'Symbol',
      'Mint',
      'Balance',
      'SpotPriceUsd',
      'PaperValueUsd',
      'SinglePoolExitUsd',
      'SplitRouteExitUsd',
      'SlippagePct',
      'Safe2PctClipUsd',
      'DaysToExit10PctADV',
      'Verdict',
      'RiskFlags',
    ];
    const lines = [
      header.join(','),
      ...audit.rows.map((r) =>
        [
          `"${r.symbol.replace(/"/g, '""')}"`,
          r.mint,
          r.amount,
          r.priceUsd ?? '',
          r.paperValueUsd.toFixed(2),
          r.singlePoolProceedsUsd?.toFixed(2) ?? '',
          r.splitProceedsUsd?.toFixed(2) ?? '',
          r.haircut !== null ? (r.haircut * 100).toFixed(2) : '',
          r.safeClipUsd.toFixed(2),
          Number.isFinite(r.daysToExit) ? r.daysToExit.toFixed(2) : 'Infinity',
          r.verdict,
          `"${r.riskFlags.map((f) => f.label).join('; ')}"`,
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egress-exit-audit-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exitRatioPct =
    audit && audit.paperTotalUsd > 0
      ? Math.min(100, Math.max(0, (audit.splitExitTotalUsd / audit.paperTotalUsd) * 100))
      : 0;

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="max-w-3xl space-y-2">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Wallet Exit Audit
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl">
            Mark every native SOL, SPL, and Token-2022 holding to real multi-pool depth,
            split-route impact, and TWAP exit capacity. Click any row to inspect pools or execute.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (walletInput.trim()) onRunAudit(walletInput.trim());
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <input
            type="text"
            value={walletInput}
            onChange={(e) => onWalletInputChange(e.target.value)}
            placeholder="Paste any Solana wallet address (base58)"
            aria-label="Solana wallet address"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 px-3.5 py-2.5 text-sm font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={loading || !walletInput.trim()}
              className="px-5 py-2.5 text-sm font-semibold rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {loading ? 'Auditing…' : 'Audit Wallet'}
            </button>
            <button
              type="button"
              onClick={() => {
                onWalletInputChange(REFERENCE_PUBLIC_WALLET);
                onRunAudit(REFERENCE_PUBLIC_WALLET);
              }}
              disabled={loading}
              className="px-3.5 py-2.5 text-sm font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              Live Wallet
            </button>
            <button
              type="button"
              onClick={onLoadBenchmark}
              disabled={loading}
              className="px-3.5 py-2.5 text-sm font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              Benchmark
            </button>
          </div>
        </form>

        {serverStatusError ? (
          <p className="text-xs text-rose-700 dark:text-rose-400">
            Egress could not verify its API configuration: {serverStatusError}
          </p>
        ) : !coingeckoConfigured ? (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Live CoinGecko data is unavailable because the Egress API reports no server-side
            CoinGecko key. Set COINGECKO_API_KEY (or a plan-specific key) in Vercel Environment
            Variables, then redeploy. Click Benchmark to inspect the deterministic multi-pool
            solver offline.
          </p>
        ) : null}

        {error && (
          <div className="p-3.5 text-sm rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300">
            {error}
          </div>
        )}
      </section>

      {isBenchmark && audit && (
        <div className="p-3.5 text-xs rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200">
          <strong>Benchmark Scenario Active:</strong> Showing deterministic multi-pool portfolio data
          (SOL, JUP, tokenized NVDAx, long-tail microcap, unpooled shadow token) to demonstrate
          math and risk diagnostics without live API credentials.
        </div>
      )}

      {loading && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] divide-y divide-slate-200 dark:divide-slate-800">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-12 px-4 flex items-center justify-between animate-pulse">
              <div className="h-3.5 w-36 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-3.5 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-3.5 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
            </div>
          ))}
        </div>
      )}

      {!audit && !loading && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-10 text-center space-y-3">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            No wallet audited yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Paste a Solana wallet address, click Live Wallet to fetch real RPC balances and CoinGecko
            pool depth, or load the deterministic Benchmark portfolio.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onLoadBenchmark}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
            >
              Load Benchmark Audit
            </button>
          </div>
        </div>
      )}

      {audit && !loading && (
        <section className="space-y-6">
          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A] p-5 space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Headline Paper Value
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {formatUsd(audit.paperTotalUsd)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Realizable Exit (Split-Route)
                </div>
                <div className="font-mono text-2xl font-semibold text-teal-700 dark:text-teal-400 mt-1">
                  {formatUsd(audit.splitExitTotalUsd)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Lost to Price Impact &amp; Fees
                </div>
                <div className="font-mono text-2xl font-semibold text-rose-700 dark:text-rose-400 mt-1">
                  -{formatUsd(audit.lostTotalUsd)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  2%-Impact Safe Capacity
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {formatUsd(audit.safeCapacityTotalUsd)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="h-3 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-teal-600 dark:bg-teal-400"
                  style={{ width: `${exitRatioPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono">
                <span>
                  {exitRatioPct.toFixed(1)}% realizable immediately via optimal split routing
                  {audit.splitRecoveryUsd > 1
                    ? ` (+${formatUsd(audit.splitRecoveryUsd)} recovered vs single-pool dump)`
                    : ''}
                </span>
                {audit.unknownCount > 0 && (
                  <span>
                    {audit.unknownCount} token{audit.unknownCount > 1 ? 's' : ''} excluded (no pool
                    data)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800/80 p-1 rounded-md">
              {(
                [
                  ['ALL', `All (${audit.rows.length})`],
                  [
                    'RISK',
                    `At Risk (${audit.rows.filter((r) => r.verdict === 'ILLIQUID' || r.verdict === 'THIN').length})`,
                  ],
                  ['LIQUID', `Liquid (${audit.rows.filter((r) => r.verdict === 'LIQUID').length})`],
                ] as Array<[FilterMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFilterMode(mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    filterMode === mode
                      ? 'bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter symbol or mint…"
                  aria-label="Filter wallet holdings"
                  className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F131A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F131A]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Asset</th>
                  <th className="py-3 px-3 font-medium text-right">Balance</th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortKey('paper')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      Paper Value <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">Realizable Exit</th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortKey('haircut')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      Slippage <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">2% Safe Clip</th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => setSortKey('days')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      10% ADV <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-3 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const status = VERDICT_LABEL[row.verdict];
                  return (
                    <tr
                      key={row.mint}
                      onClick={() => onSelectHolding(row)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.symbol}
                          </span>
                          <CopyAddress value={row.mint} head={4} tail={4} className="text-[11px]" />
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                          {row.name} · {formatPrice(row.priceUsd)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                        {formatTokens(row.amount)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-900 dark:text-slate-100">
                        {row.paperValueUsd > 0 ? formatUsd(row.paperValueUsd) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-teal-700 dark:text-teal-400">
                        {row.splitProceedsUsd !== null ? formatUsd(row.splitProceedsUsd) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-900 dark:text-slate-100">
                        {row.haircut !== null ? `-${formatPct(row.haircut * 100)}` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                        {row.safeClipUsd > 0 ? formatUsd(row.safeClipUsd) : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400">
                        {row.splitProceedsUsd !== null ? formatDays(row.daysToExit) : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span className={status.className}>{status.text}</span>
                        {row.riskFlags.length > 0 && (
                          <span className="text-slate-400 dark:text-slate-500">
                            {' '}
                            · {row.riskFlags.length} risk{row.riskFlags.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-400">
                        <ChevronRight className="w-4 h-4" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
