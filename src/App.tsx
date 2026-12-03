import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { TopBar } from './components/TopBar.tsx';
import type { ActiveTab } from './components/TopBar.tsx';
import { LandingView } from './components/LandingView.tsx';
import { WalletAuditView } from './components/WalletAuditView.tsx';
import { PreTradeSizerView } from './components/PreTradeSizerView.tsx';
import { DepthRadarView } from './components/DepthRadarView.tsx';
import { MethodologyView } from './components/MethodologyView.tsx';
import { TokenInspector } from './components/TokenInspector.tsx';
import {
  BENCHMARK_HOLDINGS,
  enrichHoldings,
  fetchServerStatus,
  fetchWalletBalances,
  getWalletProvider,
} from './lib/api.ts';
import { analyzePortfolio } from './lib/egressMath.ts';
import type { AnalyzedHolding, PortfolioAuditResult } from './lib/types.ts';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('landing');
  const [dark, setDark] = useState<boolean>(false);

  const [coingeckoConfigured, setCoingeckoConfigured] = useState(true);
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [walletInput, setWalletInput] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<PortfolioAuditResult | null>(null);
  const [isBenchmark, setIsBenchmark] = useState(false);
  const [selectedHolding, setSelectedHolding] = useState<AnalyzedHolding | null>(null);
  const [sizerMint, setSizerMint] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    fetchServerStatus()
      .then((s) => setCoingeckoConfigured(s.coingeckoConfigured))
      .catch(() => setCoingeckoConfigured(false));
  }, []);

  const runWalletAudit = async (address: string) => {
    setActiveTab('audit');
    setWalletInput(address);
    setAuditLoading(true);
    setAuditError(null);
    setIsBenchmark(false);
    setSelectedHolding(null);
    try {
      const balances = await fetchWalletBalances(address);
      if (balances.length === 0) {
        setAuditResult(analyzePortfolio([]));
        return;
      }
      const enriched = await enrichHoldings(balances);
      setAuditResult(analyzePortfolio(enriched));
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to audit wallet');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleLoadBenchmark = () => {
    setActiveTab('audit');
    setAuditError(null);
    setIsBenchmark(true);
    setSelectedHolding(null);
    setAuditResult(analyzePortfolio(BENCHMARK_HOLDINGS));
  };

  const handleConnectWallet = async () => {
    const provider = getWalletProvider();
    if (!provider) {
      setAuditError(
        'No Solana browser wallet detected (Phantom, Solflare, or Backpack). Paste any wallet address below or click Benchmark.',
      );
      setActiveTab('audit');
      return;
    }
    try {
      const res = await provider.connect();
      const pubkey = res.publicKey.toString();
      setConnectedWallet(pubkey);
      await runWalletAudit(pubkey);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Wallet connection rejected');
    }
  };

  const handleDisconnectWallet = async () => {
    const provider = getWalletProvider();
    try {
      await provider?.disconnect?.();
    } catch {
      // ignore disconnect errors
    }
    setConnectedWallet(null);
  };

  const handleInspectFromRadar = (mint: string) => {
    setSizerMint(mint);
    setActiveTab('sizer');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] dark:bg-[#090B0F] text-slate-900 dark:text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        connectedWallet={connectedWallet}
        onConnectWallet={handleConnectWallet}
        onDisconnectWallet={handleDisconnectWallet}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {activeTab === 'landing' && (
          <LandingView
            onAuditWallet={runWalletAudit}
            onLoadBenchmark={handleLoadBenchmark}
            onOpenSizer={() => setActiveTab('sizer')}
            onOpenRadar={() => setActiveTab('radar')}
          />
        )}

        {activeTab === 'audit' && (
          <WalletAuditView
            walletInput={walletInput}
            onWalletInputChange={setWalletInput}
            onRunAudit={runWalletAudit}
            onLoadBenchmark={handleLoadBenchmark}
            loading={auditLoading}
            error={auditError}
            audit={auditResult}
            isBenchmark={isBenchmark}
            coingeckoConfigured={coingeckoConfigured}
            onSelectHolding={setSelectedHolding}
          />
        )}

        {activeTab === 'sizer' && (
          <PreTradeSizerView
            initialMint={sizerMint}
            coingeckoConfigured={coingeckoConfigured}
          />
        )}

        {activeTab === 'radar' && (
          <DepthRadarView
            coingeckoConfigured={coingeckoConfigured}
            onInspectMint={handleInspectFromRadar}
          />
        )}

        {activeTab === 'methodology' && <MethodologyView />}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131A]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>
            Onchain pool depth &amp; pricing by{' '}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-slate-900 dark:hover:text-slate-100"
            >
              CoinGecko API
            </a>
            . Execution quotes verified via Jupiter. Informational risk analytics only; not
            financial advice.
          </p>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label="Toggle color theme"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {dark ? 'Light' : 'Dark'}
          </button>
        </div>
      </footer>

      <TokenInspector
        holding={selectedHolding}
        connectedWallet={connectedWallet}
        isBenchmark={isBenchmark}
        onClose={() => setSelectedHolding(null)}
      />
    </div>
  );
}

export default App;
