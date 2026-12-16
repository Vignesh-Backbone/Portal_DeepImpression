import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

export interface AmazonConnectionInfo {
  connected: boolean; region: 'NA' | 'EU' | 'FE' | null; name: string | null; lwaUserId: string | null;
  consentAt: string | null; expiresAt: string | null; daysLeft: number | null; state: 'ok' | 'warn' | 'expired' | null;
  scopes: string[]; lastError: string | null;
}

export interface AmazonStatus {
  connection: AmazonConnectionInfo;
  app: { configured: boolean; redirectUri: string; scopes: string[] };
  accounts: { total: number; enabled: number; mapped: number; readOnly: number; errors: number };
}

export interface AmazonAccountRow {
  id: string; profileId: string; name: string; countryCode: string; currency: string; timezone: string;
  accountType: string; region: string; isEnabled: boolean; clientId: string | null; clientName: string | null; brand: string | null;
  canWrite: boolean | null; writeCheckedAt: string | null; lastSeenAt: string | null;
  lastSyncedAt: string | null; lastSyncError: string | null; syncedFrom: string | null; reportsWaiting: number; targetAcos: number | null; changesEnabled: boolean; hidden: boolean;
}

async function api<T>(url: string, init?: RequestInit, fallback = 'Something went wrong'): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({})) as { data?: T; error?: unknown };
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : fallback);
  return json.data as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function useAmazonStatus() {
  return useQuery({ queryKey: ['amazon', 'status'], queryFn: () => api<AmazonStatus>('/api/amazon/status'), staleTime: 30_000 });
}

export function useAmazonAccounts() {
  return useQuery({ queryKey: ['amazon', 'accounts'], queryFn: () => api<AmazonAccountRow[]>('/api/amazon/accounts?hidden=1'), staleTime: 15_000 });
}

export function useDiscoverAmazonAccounts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ found: number; added: number; updated: number; hosts: { region: string; count: number; error?: string }[] }>('/api/amazon/accounts/discover', { method: 'POST' }),
    onSuccess: (r) => {
      const failed = r.hosts.filter((h) => h.error);
      toast.success(`${r.found} ad account${r.found === 1 ? '' : 's'} found (${r.added} new)`, failed.length ? { description: `Not reached: ${failed.map((h) => `${h.region} (${h.error})`).join(', ')}` } : undefined);
      void qc.invalidateQueries({ queryKey: ['amazon'] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useUpdateAmazonAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; clientId?: string | null; brand?: string | null; isEnabled?: boolean; changesEnabled?: boolean }) =>
      api<{ backfillQueued?: number }>(`/api/amazon/accounts/${id}`, jsonInit('PATCH', body)),
    onSuccess: (r) => {
      if (r?.backfillQueued) toast.success(`Tracking on: ${r.backfillQueued} history reports queued`, { description: 'Amazon keeps 90 days for Sponsored Products and 60 for Brands and Display. The first numbers arrive within about 30 minutes.' });
      void qc.invalidateQueries({ queryKey: ['amazon'] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useHideAmazonAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, hidden }: { id: string; hidden: boolean }) => api('/api/amazon/accounts/hide', jsonInit('POST', { ids: [id], hidden })),
    onSuccess: (_r, v) => { toast.success(v.hidden ? 'Account hidden' : 'Account back on the list'); void qc.invalidateQueries({ queryKey: ['amazon'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useSetAmazonTargetAcos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, targetAcos }: { id: string; targetAcos: number | null }) =>
      api(`/api/amazon/accounts/${id}/settings`, jsonInit('PATCH', { targetAcos })),
    onSuccess: () => { toast.success('Target ACOS saved'); void qc.invalidateQueries({ queryKey: ['amazon'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useRefreshAmazonAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, checkWrite, days }: { id: string; checkWrite?: boolean; days?: number }) =>
      api<{ name: string; write: { canWrite: boolean | null; note: string } | null; queued: number; note?: string }>(`/api/amazon/accounts/${id}/sync`, jsonInit('POST', { checkWrite, days })),
    onSuccess: (r) => {
      if (r.queued) toast.success(`${r.name}: ${r.queued} reports queued`, { description: r.note });
      else if (r.write) (r.write.canWrite === false ? toast.warning : toast.success)(`${r.name}: ${r.write.note}`);
      else toast.success(`${r.name}: details refreshed`);
      void qc.invalidateQueries({ queryKey: ['amazon'] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useDisconnectAmazon() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/api/amazon/connection', { method: 'DELETE' }),
    onSuccess: () => { toast.success('Amazon Ads disconnected'); void qc.invalidateQueries({ queryKey: ['amazon'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export interface AmazonChangeRow {
  changeId: string; accountId: string; accountName?: string; type: string; status: string; summary: string; reason: string | null;
  createdAt: string; appliedAt: string | null; undoneAt: string | null; error: string | null;
}

export function useAmazonChanges() {
  return useQuery({ queryKey: ['amazon', 'changes'], queryFn: () => api<AmazonChangeRow[]>('/api/amazon/changes?limit=20') });
}

export function useAmazonChangeSettings() {
  return useQuery({ queryKey: ['amazon', 'change-settings'], queryFn: () => api<{ paused: boolean; reason: string | null; blocked: string | null }>('/api/amazon/changes/settings') });
}

export function useAmazonApprovers() {
  return useQuery({ queryKey: ['amazon', 'approvers'], queryFn: () => api<{ clientId: string; approvers: { userId: string; name: string | null }[] }[]>('/api/amazon/approvers') });
}

export function useSetAmazonChangesPaused() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { paused: boolean; reason?: string }) => api('/api/amazon/changes/settings', jsonInit('PATCH', body)),
    onSuccess: (_r, v) => { toast.success(v.paused ? 'Amazon changes paused' : 'Amazon changes allowed again'); void qc.invalidateQueries({ queryKey: ['amazon'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
}
