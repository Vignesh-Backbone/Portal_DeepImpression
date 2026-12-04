'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Rupees, no decimals unless needed: ₹1,23,456 */
export const inr = (n: number | null | undefined) =>
  n == null ? '—' : `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: n % 1 ? 2 : 0 }).format(n)}`;

export const INPUT = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
export const LABEL = 'mb-1 block text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55';
export const BTN = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover active:scale-[0.98] disabled:opacity-60';
export const BTN_GHOST = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200/70 dark:hover:bg-surface-dark-3';

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className={LABEL}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-400 dark:text-violet-300/45">{hint}</p>}
    </div>
  );
}

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  // Drawn at the top level of the page: a page wrapper that is animated would otherwise shift a "fixed" window sideways.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={cn('relative mx-4 flex max-h-[92vh] w-full flex-col rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-violet-900/40 dark:bg-surface-dark-2', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-violet-900/30">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-surface-dark-3" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-3 border-t border-gray-100 px-6 py-4 dark:border-violet-900/30">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function StatCard({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
      <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">{label}</p>
      <p className={cn('text-xl font-semibold tabular-nums text-gray-900 dark:text-white 2xl:text-2xl', tone)}>{value}</p>
      {note && <p className="mt-1 text-xs text-gray-400 dark:text-violet-300/45">{note}</p>}
    </div>
  );
}
