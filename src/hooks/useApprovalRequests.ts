import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';

export interface ApprovalRequestRow {
  id: string; clientId: string; kind?: 'EVENT_PLAN' | 'MONTHLY_PLAN' | 'STOCK_PO' | null; title: string; details: string;
  files: { i: number; name: string; mime: string; size: number }[];
  sentToName: string | null; sentToEmail: string | null; sentToPhone: string | null;
  createdAt: string; expiresAt: string; revokedAt: string | null; firstViewedAt: string | null; viewCount: number;
  decision: 'APPROVED' | 'REJECTED' | 'CHANGES' | null; decidedAt: string | null; comment: string | null;
  approverName: string | null; approverEmail: string | null; emailVerified: boolean; approverPhone: string | null;
  approverIp: string | null; approverAgent: string | null; createdBy: string | null;
}

const key = (clientId: string) => ['clients', clientId, 'approval-requests'];

export const useApprovalRequests = (clientId: string, enabled = true) => useQuery({
  queryKey: key(clientId), enabled, staleTime: 30_000, refetchInterval: 60_000,
  queryFn: async () => {
    const res = await fetch(`/api/clients/${clientId}/approval-requests`);
    if (!res.ok) throw new Error((await errBody(res)).error || 'Could not load approval requests');
    return ((await res.json()) as { data: ApprovalRequestRow[] }).data;
  },
});

/** Creates a request (multipart, with files). Returns the one-time link. */
export function useCreateApprovalRequest(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (form: FormData) => {
      const res = await fetch(`/api/clients/${clientId}/approval-requests`, { method: 'POST', body: form });
      if (!res.ok) throw new Error((await errBody(res)).error || 'Could not create the request');
      return ((await res.json()) as { data: ApprovalRequestRow & { url: string; emailed: boolean } }).data;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: key(clientId) }); },
    onError: (e) => toast.error((e as Error).message),
  });
}

export function useRevokeApprovalRequest(clientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/approval-requests/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await errBody(res)).error || 'Could not withdraw it');
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: key(clientId) }); toast.success('Request withdrawn. The link no longer works.'); },
    onError: (e) => toast.error((e as Error).message),
  });
}
