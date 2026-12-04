import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { ChangeKind } from '@/lib/wfh';

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface WfhRow {
  id: string; fromDate: string; toDate: string; days: number; reason: string; status: RequestStatus;
  source: string | null; remarks: string | null; createdAt: string;
}

export interface Person { id: string; name: string; designation: string | null; avatarUrl: string | null }
export interface WfhApprovalRow extends WfhRow { user: Person }
export interface ChangeApprovalRow {
  id: string; kind: ChangeKind; rangeFrom: string; rangeTo: string; reason: string; status: RequestStatus; remarks: string | null; createdAt: string;
  user: Person; leave: { id: string; type: string; fromDate: string; toDate: string; days: number };
}

const refreshAll = (qc: QueryClient) => {
  for (const key of [['wfh'], ['leaves'], ['approvals'], ['attendance'], ['dashboard']]) void qc.invalidateQueries({ queryKey: key });
};

async function send<T>(url: string, method: string, body?: object, fallback = 'Something went wrong'): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await errBody(res)).error || fallback);
  return ((await res.json().catch(() => ({}))) as { data?: T }).data as T;
}

// ── Mine ──────────────────────────────────────────────────────────────────────

export const useMyWfh = () => useQuery({
  queryKey: ['wfh', 'mine'],
  queryFn: async () => {
    const res = await fetch('/api/wfh');
    if (!res.ok) throw new Error('Could not load your work from home requests');
    return ((await res.json()) as { data: WfhRow[] }).data;
  },
  staleTime: 30_000,
});

export function useRequestWfh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fromDate: string; toDate: string; reason: string }) => send<WfhRow>('/api/wfh', 'POST', v),
    onSuccess: () => { refreshAll(qc); toast.success('Sent. Any one admin can approve it.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useCancelWfh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => send<WfhRow>(`/api/wfh/${id}`, 'DELETE'),
    onSuccess: () => { refreshAll(qc); toast.success('Cancelled.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRequestLeaveChange(leaveId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: ChangeKind; fromDate: string; toDate: string; reason: string }) => send<unknown>(`/api/leaves/${leaveId}/changes`, 'POST', v),
    onSuccess: () => { refreshAll(qc); toast.success('Sent. Your leave stays as it is until an admin approves the change.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useWithdrawLeaveChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => send<unknown>(`/api/leave-changes/${id}`, 'DELETE'),
    onSuccess: () => { refreshAll(qc); toast.success('Change request withdrawn.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── Admin ─────────────────────────────────────────────────────────────────────

export interface WfhApprovals { wfh: WfhApprovalRow[]; changes: ChangeApprovalRow[]; recentWfh: WfhApprovalRow[]; recentChanges: ChangeApprovalRow[] }

export const useWfhApprovals = (enabled = true) => useQuery({
  queryKey: ['approvals', 'wfh'],
  enabled,
  queryFn: async () => {
    const res = await fetch('/api/approvals/wfh');
    if (!res.ok) throw new Error('Could not load the requests');
    return ((await res.json()) as { data: WfhApprovals }).data;
  },
  staleTime: 30_000,
});

export function useDecideWfh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; decision: 'APPROVE' | 'REJECT'; remarks?: string }) => send<unknown>(`/api/approvals/wfh/${v.id}`, 'PATCH', { decision: v.decision, remarks: v.remarks ?? null }),
    onSuccess: (_d, v) => { refreshAll(qc); toast.success(v.decision === 'APPROVE' ? 'Approved. They have been told.' : 'Not approved. They have been told.'); },
    onError: (e: Error) => { toast.error(e.message); refreshAll(qc); },
  });
}

export function useDecideLeaveChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; decision: 'APPROVE' | 'REJECT'; remarks?: string }) => send<unknown>(`/api/approvals/leave-changes/${v.id}`, 'PATCH', { decision: v.decision, remarks: v.remarks ?? null }),
    onSuccess: (_d, v) => { refreshAll(qc); toast.success(v.decision === 'APPROVE' ? 'Approved and applied. They have been told.' : 'Not approved. The leave stays as it was.'); },
    onError: (e: Error) => { toast.error(e.message); refreshAll(qc); },
  });
}
