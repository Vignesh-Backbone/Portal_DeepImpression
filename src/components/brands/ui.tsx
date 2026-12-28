/** Shared look for the My Brands pieces. Text colours stay readable in dark mode (violet-100 is navy there: never use it for text). */
import { cn } from '@/lib/utils';

export const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
export const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400 whitespace-nowrap';
export const td = 'px-3 py-2 text-sm text-gray-800 dark:text-gray-100';
export const muted = 'text-xs text-gray-500 dark:text-gray-400';
export const h2 = 'text-sm font-semibold text-gray-900 dark:text-white';
export const btn = 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/15 dark:text-gray-100 dark:hover:bg-white/5';
export const primary = 'rounded-lg bg-[#2B246D] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#221C57] disabled:opacity-50 dark:bg-[#7A71CF] dark:hover:bg-[#8F87D8]';
export const field = 'rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400 dark:border-white/15 dark:bg-white/5 dark:text-white dark:placeholder:text-gray-500';
export const tone = { good: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', bad: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300', plain: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200' };
export type Tone = keyof typeof tone;
export const Chip = ({ t, children }: { t: Tone; children: React.ReactNode }) => <span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', tone[t])}>{children}</span>;
const SYMBOL: Record<string, string> = { INR: '₹', AED: 'AED ', SAR: 'SAR ', USD: '$', GBP: '£' };
export const money = (v: number | null | undefined, cur = 'INR') => (v == null ? '—' : `${v < 0 ? '−' : ''}${SYMBOL[cur] ?? ''}${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
export const int = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('en-IN'));
export const dayText = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—');
