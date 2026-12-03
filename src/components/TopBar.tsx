import { useState } from 'react';
import { Menu, X } from 'lucide-react';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#090B0F]/95 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('landing');
            setMobileMenuOpen(false);
          }}
          className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          Egress
        </a>

        {/* Desktop Nav */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 overflow-x-auto no-scrollbar"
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

        <div className="hidden md:block shrink-0">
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

        {/* Mobile Hamburger Button */}
        <div className="flex md:hidden items-center gap-2">
          {connectedWallet ? (
            <button
              type="button"
              onClick={onDisconnectWallet}
              className="px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 truncate max-w-[120px]"
            >
              {shortAddr(connectedWallet)}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-label="Toggle mobile menu"
            className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090B0F] px-4 py-4 space-y-3">
          <nav className="flex flex-col space-y-2">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-sm font-medium rounded-md transition-colors ${
                    active
                      ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            {connectedWallet ? (
              <button
                type="button"
                onClick={() => {
                  onDisconnectWallet();
                  setMobileMenuOpen(false);
                }}
                className="w-full px-4 py-2.5 text-xs font-mono font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-center"
              >
                Disconnect {shortAddr(connectedWallet)}
              </button>
            ) : activeTab === 'landing' ? (
              <button
                type="button"
                onClick={() => {
                  onSelectTab('audit');
                  setMobileMenuOpen(false);
                }}
                className="w-full px-4 py-2.5 text-xs font-semibold rounded-md bg-teal-600 text-white text-center"
              >
                Launch Terminal
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onConnectWallet();
                  setMobileMenuOpen(false);
                }}
                className="w-full px-4 py-2.5 text-xs font-semibold rounded-md bg-teal-600 text-white text-center"
              >
                Connect Wallet
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
