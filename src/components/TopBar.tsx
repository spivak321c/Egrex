import { shortAddr } from '../lib/format.ts';

export type ActiveTab = 'landing' | 'audit' | 'sizer' | 'radar' | 'methodology';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  connectedWallet: string | null;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'landing', label: 'Overview' },
  { id: 'audit', label: 'Wallet Audit' },
  { id: 'sizer', label: 'Pre-Trade Sizer' },
  { id: 'radar', label: 'Depth Radar' },
  { id: 'methodology', label: 'Methodology' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  connectedWallet,
  onConnectWallet,
  onDisconnectWallet,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#090B0F]/95 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('landing');
          }}
          className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          Egress
        </a>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-6 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-teal-600 dark:border-teal-400 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          {connectedWallet ? (
            <button
              type="button"
              onClick={onDisconnectWallet}
              title={connectedWallet}
              className="px-4 py-2 text-xs font-mono font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {shortAddr(connectedWallet)} · Disconnect
            </button>
          ) : activeTab === 'landing' ? (
            <button
              type="button"
              onClick={() => onSelectTab('audit')}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-teal-600 hover:bg-teal-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Launch Terminal
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectWallet}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-teal-600 hover:bg-teal-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connect Wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
