'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { financeFetch } from '@/hooks/useFinance';
import type { BooksData, BooksLine } from '@/lib/finance/books/server';

export type { BooksData, BooksLine };

export function useBooks(fy: number | null) {
  return useQuery({ queryKey: ['books', fy], queryFn: () => financeFetch<BooksData>(`/api/finance/books${fy ? `?fy=${fy}` : ''}`) });
}

/** Any change: send it, then reload the numbers. */
export function useBooksAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ url, method = 'POST', body }: { url: string; method?: string; body?: unknown; ok?: string }) =>
      financeFetch<Record<string, unknown>>(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }),
    onSuccess: async (_d, v) => { if (v.ok) toast.success(v.ok); await qc.invalidateQueries({ queryKey: ['books'] }); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
export const monthLong = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayName = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
export const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export const CARD = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3';
export const HEAD = 'text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55';
export const TH = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55';
export const TD = 'px-3 py-2 text-sm text-gray-700 dark:text-violet-200/70';
export const NUM = 'px-3 py-2 text-right text-sm tabular-nums text-gray-900 dark:text-white';
export const SELECT = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';

export type BooksTab = 'overview' | 'cashflow' | 'pending' | 'bank' | 'salaries' | 'dues' | 'tally' | 'uploads';
