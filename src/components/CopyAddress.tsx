import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { shortAddr } from '../lib/format.ts';

interface CopyAddressProps {
  value: string;
  head?: number;
  tail?: number;
  className?: string;
}

export function CopyAddress({
  value,
  head = 6,
  tail = 4,
  className = '',
}: CopyAddressProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={value}
      aria-label={`Copy address ${value}`}
      className={`inline-flex items-center gap-1.5 font-mono text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer ${className}`}
    >
      <span>{shortAddr(value, head, tail)}</span>
      {copied ? (
        <Check className="w-3 h-3 text-teal-500" />
      ) : (
        <Copy className="w-3 h-3 opacity-70" />
      )}
    </button>
  );
}
