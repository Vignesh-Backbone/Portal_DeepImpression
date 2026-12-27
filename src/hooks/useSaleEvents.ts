import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import { SPOTLIGHT_KEY } from '@/hooks/useSpotlight';
import type { SaleView } from '@/lib/saleEventsServer';
import type { MarkKind } from '@/lib/saleEvents';

export const SALE_EVENTS_KEY = ['sale-events'] as const;
export interface SaleData { events: SaleView[]; isLead: boolean; canManage: boolean }

export function useSaleEvents(enabled = true) {
  return useQuery({
    enabled,
    queryKey: SALE_EVENTS_KEY,
    queryFn: async (): Promise<SaleData> => {
      const res = await fetch('/api/sale-events');
      if (!res.ok) throw new Error((await errBody(res)).error);
      return ((await res.json()) as { data: SaleData }).data;
    },
    staleTime: 30_000,
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: SALE_EVENTS_KEY }), qc.invalidateQueries({ queryKey: SPOTLIGHT_KEY })]);
}

export interface NewSale { title: string; platform: string; start: string; end: string; planDue: string; dealsDue: string; note: string; clients: boolean }

export function useAddSale() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (v: NewSale) => {
      const res = await fetch('/api/sale-events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      if (!res.ok) throw new Error((await errBody(res)).error);
      return ((await res.json()) as { data: { told: number } }).data;
    },
    onSuccess: (d) => { toast.success(d.told ? `Sale event added. ${d.told} ${d.told === 1 ? 'KAM has' : 'KAMs have'} been told.` : 'Sale event added.'); return refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRemoveSale() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/sale-events?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await errBody(res)).error);
    },
    onSuccess: () => { toast.success('Sale event removed.'); return refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useMarkBrand(eventId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (v: { clientId: string; kind: MarkKind; on: boolean; link?: string }) => {
      const res = await fetch(`/api/sale-events/${encodeURIComponent(eventId)}/mark`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      if (!res.ok) throw new Error((await errBody(res)).error);
    },
    onSuccess: () => refresh(),
    onError: (e: Error) => toast.error(e.message),
  });
}
