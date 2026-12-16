import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { BrandKit, Health, NoteKind, ProgressLine, TimelineEvent } from '@/lib/clientRules';
import type { ClientFile } from '@/lib/clientDrive';
import type { ClientBrand } from '@/lib/clientAccounts';
import type { Team, WorkEntry } from '@/lib/clientWork';

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await errBody(res)).error || 'Something went wrong');
  return ((await res.json().catch(() => ({}))) as { data?: T }).data as T;
}

function useRefresh(clientId: string) {
  const qc = useQueryClient();
  return (...keys: string[]) => {
    void qc.invalidateQueries({ queryKey: ['clients', 'detail', clientId] });
    void qc.invalidateQueries({ queryKey: ['clients', clientId, ...keys] });
    void qc.invalidateQueries({ queryKey: ['clients'], exact: true });
  };
}

// ── Timeline and notes ────────────────────────────────────────────────────────

export const useClientTimeline = (clientId: string) => useInfiniteQuery({
  queryKey: ['clients', clientId, 'timeline'],
  initialPageParam: '' as string,
  queryFn: ({ pageParam }) => call<{ events: TimelineEvent[]; next: string | null }>(`/api/clients/${clientId}/timeline${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`),
  getNextPageParam: (last) => last.next ?? undefined,
  staleTime: 30_000,
});

export function useAddNote(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: { kind: NoteKind; body: string; occurredAt?: string }) => call<unknown>(`/api/clients/${clientId}/notes`, 'POST', v),
    onSuccess: () => { refresh('timeline'); toast.success('Added to the timeline.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useDeleteNote(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (noteId: string) => call<unknown>(`/api/clients/${clientId}/notes/${noteId}`, 'DELETE'),
    onSuccess: () => { refresh('timeline'); toast.success('Removed.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── People at the client ──────────────────────────────────────────────────────

export interface ContactRow { id: string; name: string; role: string | null; email: string | null; phone: string | null; notes: string | null }
export type ContactInput = { name: string; role?: string; email?: string; phone?: string; notes?: string };

export const useContacts = (clientId: string) => useQuery({ queryKey: ['clients', clientId, 'contacts'], queryFn: () => call<ContactRow[]>(`/api/clients/${clientId}/contacts`), staleTime: 60_000 });

export function useSaveContact(clientId: string, contactId?: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: ContactInput) => call<ContactRow>(contactId ? `/api/clients/${clientId}/contacts/${contactId}` : `/api/clients/${clientId}/contacts`, contactId ? 'PATCH' : 'POST', v),
    onSuccess: () => { refresh('contacts'); toast.success(contactId ? 'Contact updated.' : 'Contact added.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useDeleteContact(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (contactId: string) => call<unknown>(`/api/clients/${clientId}/contacts/${contactId}`, 'DELETE'),
    onSuccess: () => { refresh('contacts'); toast.success('Contact removed.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── Brand kit and health ──────────────────────────────────────────────────────

export function useSaveBrandKit(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (kit: BrandKit) => call<BrandKit>(`/api/clients/${clientId}/brand-kit`, 'PUT', kit),
    onSuccess: () => { refresh(); toast.success('Brand kit saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useSetHealth(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: { health: Health | null; healthNote?: string }) => call<unknown>(`/api/clients/${clientId}/health`, 'PATCH', v),
    onSuccess: () => { refresh(); toast.success('Saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useSaveBrands(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (brands: ClientBrand[]) => call<ClientBrand[]>(`/api/clients/${clientId}/brands`, 'PUT', { brands }),
    onSuccess: () => { refresh(); toast.success('Brands and ASINs saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── Monthly deliverables ──────────────────────────────────────────────────────

export interface DeliverableLine extends ProgressLine { matches: { id: string; humanId: string; title: string }[] }

export const useDeliverables = (clientId: string, month: string) => useQuery({
  queryKey: ['clients', clientId, 'deliverables', month],
  queryFn: () => call<{ month: string; lines: DeliverableLine[] }>(`/api/clients/${clientId}/deliverables?month=${month}`),
  staleTime: 30_000,
  placeholderData: (prev) => prev,
});

export function useSaveDeliverable(clientId: string, lineId?: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: { label: string; perMonth: number; keywords: string[] }) => call<unknown>(lineId ? `/api/clients/${clientId}/deliverables/${lineId}` : `/api/clients/${clientId}/deliverables`, lineId ? 'PATCH' : 'POST', v),
    onSuccess: () => { refresh('deliverables'); toast.success('Saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useDeleteDeliverable(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (lineId: string) => call<unknown>(`/api/clients/${clientId}/deliverables/${lineId}`, 'DELETE'),
    onSuccess: () => { refresh('deliverables'); toast.success('Removed.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── Drive ─────────────────────────────────────────────────────────────────────

export interface ClientFiles { hasFolder: boolean; url: string | null; files: ClientFile[]; folders: { id: string; name: string }[]; problem?: string }

export const useClientFiles = (clientId: string, enabled = true) => useQuery({
  queryKey: ['clients', clientId, 'files'],
  enabled,
  queryFn: () => call<ClientFiles>(`/api/clients/${clientId}/files`),
  staleTime: 60_000,
});

export function useMakeDriveFolder(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: () => call<{ folderId: string; url: string }>(`/api/clients/${clientId}/drive`, 'POST'),
    onSuccess: () => { refresh('files'); toast.success('Drive folder is ready.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useShareClientsWithTeam() {
  return useMutation({
    mutationFn: () => call<{ added: number; already: number; failed: { email: string; reason: string }[] }>('/api/admin/clients-drive/share', 'POST'),
    onError: (e: Error) => toast.error(e.message),
  });
}

// ── Money (admin) ─────────────────────────────────────────────────────────────

export interface ClientMoney { party: string; financialYear: string; receivedThisYear: number; paymentsThisYear: number; receivedAllTime: number; lastPaymentOn: string | null }
export const useClientMoney = (clientId: string, enabled: boolean) => useQuery({ queryKey: ['clients', clientId, 'money'], enabled, queryFn: () => call<ClientMoney>(`/api/clients/${clientId}/money`), staleTime: 120_000 });

// ── Work done for the client ──────────────────────────────────────────────────

export interface WorkRow extends WorkEntry { taskId: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED'; reviewNote: string | null; reviewedByName: string | null; createdById: string; doneById: string; sourceNote?: string | null }
export interface UnloggedTask { id: string; humanId: string; title: string; date: string; minutes: number | null; doneById: string | null; doneByName: string | null; team: Team }
export interface WorkLog { entries: WorkRow[]; unlogged: UnloggedTask[]; canApprove: boolean; me: { id: string; team: Team } }

export const useWorkLog = (clientId: string) => useQuery({ queryKey: ['clients', clientId, 'work-log'], queryFn: () => call<WorkLog>(`/api/clients/${clientId}/work-log`), staleTime: 30_000 });

export function useSaveWork(clientId: string, entryId?: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: Record<string, unknown>) => call<unknown>(entryId ? `/api/clients/${clientId}/work-log/${entryId}` : `/api/clients/${clientId}/work-log`, entryId ? 'PATCH' : 'POST', v),
    onSuccess: () => { refresh('work-log'); toast.success('Saved.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useReviewWork(clientId: string) {
  const refresh = useRefresh(clientId);
  return useMutation({
    mutationFn: (v: { entryId: string; action: 'approve' | 'reject' | 'remove'; note?: string }) => call<unknown>(`/api/clients/${clientId}/work-log/${v.entryId}`, 'PATCH', { action: v.action, note: v.note }),
    onSuccess: () => refresh('work-log'),
    onError: (e: Error) => toast.error(e.message),
  });
}
