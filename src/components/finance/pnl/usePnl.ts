'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { financeFetch } from '@/hooks/useFinance';
import type { PnlData } from '@/lib/finance/pnl/server';
import { periodLabel } from '@/lib/finance/pnl/periods';

export type { PnlData };
export type PnlLineRow = PnlData['lines'][number];

export function usePnl(fy: number | null) {
  return useQuery({
    queryKey: ['pnl', fy],
    queryFn: () => financeFetch<PnlData>(`/api/finance/pnl${fy ? `?fy=${fy}` : ''}`),
  });
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Any change: send it, then reload the page's numbers. */
export function usePnlAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ url, method = 'POST', body, form }: { url: string; method?: string; body?: unknown; form?: FormData; ok?: string }) =>
      financeFetch<Record<string, unknown>>(url, form ? { method, body: form } : json(method, body ?? {})),
    onSuccess: async (_d, v) => { if (v.ok) toast.success(v.ok); await qc.invalidateQueries({ queryKey: ['pnl'] }); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export const monthName = (m: string) => periodLabel(m) ?? new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
export const dayName = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
/** ₹12.3L / ₹1.2Cr style for tight cells. */
export const lakh = (n: number | null | undefined) => {
  if (n == null) return '—';
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)}L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)}K`;
  return `${s}₹${Math.round(a)}`;
};
