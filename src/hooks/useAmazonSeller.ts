import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

export interface SellerConnection {
  id: string; sellingPartnerId: string; country: string; kind: 'seller' | 'vendor'; clientId: string | null; clientName: string | null;
  consentAt: string; daysLeft: number; state: 'ok' | 'warn' | 'expired'; lastCheckedAt: string | null; lastError: string | null;
  data: { syncedAt: string | null; error: string | null; started: boolean; waiting: number; failed: number; lastFailure: string | null };
}

export interface SellerSetup {
  app: { configured: boolean; draft: boolean; missing: string[]; loginUri: string; redirectUri: string };
  stores: { country: string; label: string }[];
  connections: SellerConnection[];
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({})) as { data?: T; error?: unknown };
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong');
  return json.data as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const KEY = ['amazon', 'seller'];

export function useSellerSetup() {
  return useQuery({ queryKey: KEY, queryFn: () => api<SellerSetup>('/api/amazon/sp/connections'), staleTime: 15_000 });
}

export function useSellerInvite() {
  return useMutation({
    mutationFn: (body: { clientId: string; country: string; kind: 'seller' | 'vendor' }) => api<{ url: string; clientName: string; store: string; validDays: number }>('/api/amazon/sp/invite', jsonInit('POST', body)),
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useTestSeller() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ ok: boolean; stores: string[]; error: string | null }>(`/api/amazon/sp/connections/${id}`, { method: 'POST' }),
    onSuccess: (r) => {
      if (r.ok) toast.success('Amazon answered: the connection works', r.stores.length ? { description: `Stores: ${r.stores.join(', ')}` } : undefined);
      else toast.error(r.error ?? 'Amazon did not answer', { duration: 9000 });
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useLinkSeller() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, clientId }: { id: string; clientId: string | null }) => api(`/api/amazon/sp/connections/${id}`, jsonInit('PATCH', { clientId })),
    onSuccess: () => { toast.success('Saved'); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useDisconnectSeller() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/api/amazon/sp/connections/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Seller account disconnected'); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function usePullSeller() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ queued: number; submitted: number; saved: number; failed: number }>(`/api/amazon/sp/connections/${id}/pull`, { method: 'POST' }),
    onSuccess: (r) => {
      toast.success(`Asked Amazon for ${r.submitted} report${r.submitted === 1 ? '' : 's'}`, { description: 'Amazon builds them in the background. The numbers arrive over the next hour or two.' });
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error((e as Error).message),
  });
}
