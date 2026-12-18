import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { FunnelSummary } from '@/lib/finance/funnel';
import type { Cycle, Renewal } from '@/lib/finance/subscriptions';

/** fetch for the finance API: returns the data, or throws the server's plain-words error. */
export async function financeFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({})) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong. Please try again.');
  return json.data as T;
}
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Lead {
  id: string; name: string; company: string | null; phone: string | null; email: string | null; source: string | null;
  stage: string; valueInr: number | null; nextFollowUp: string | null; notes: string | null; lostReason: string | null;
  ownerId: string | null; clientId: string | null; createdAt: string; updatedAt: string; stageChangedAt: string;
  proposalName?: string | null; proposalUrl?: string | null; proposalAt?: string | null; terms?: string | null; valueFromDeck?: boolean; proposalFinal?: boolean;
}
export interface LeadActivity { id: string; kind: string; text: string; createdAt: string }
export interface LeadsData { leads: Lead[]; summary: FunnelSummary }

export interface Attachment { name: string; fileId: string; mime: string; size: number }
export interface LedgerRow {
  id: string; date: string; direction: 'IN' | 'OUT'; amount: number; gst: number | null; category: string; party: string | null;
  note: string | null; method: string | null; source: string; refId: string | null; attachments: Attachment[] | null;
}
export interface LedgerData { entries: LedgerRow[]; totals: { in: number; out: number; net: number }; byCategory: { category: string; amount: number }[] }

export interface Subscription {
  id: string; name: string; vendor: string | null; category: string; amount: number; cycle: Cycle; nextRenewal: string;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'ENDED'; autoRenew: boolean; remindDaysBefore: number; startedOn: string | null; notes: string | null;
  kind: string | null; emiTotal: number | null; emiPaid: number | null; paymentMethod: string | null;
}
export interface SubscriptionsData {
  subscriptions: Subscription[]; today: string;
  totals: { activeCount: number; monthly: number; yearly: number };
  upcoming: Renewal[];
  forecast: { month: string; total: number; renewals: Renewal[] }[];
}

export interface Dashboard {
  today: string;
  store: { kind: 'drive' | 'dev' | 'none'; ok: boolean; reason: string | null };
  series: { month: string; in: number; out: number; net: number }[];
  fy: { label: string; in: number; out: number; net: number; gst: { collected: number; paid: number; payable: number }; byCategory: { category: string; amount: number }[] };
  month: { in: number; out: { category: string; amount: number }[]; net: number };
  committed: { monthly: number; byKind: { kind: string; monthly: number; count: number }[]; emiOutstanding: number };
  upcoming: (Renewal & { kind: string })[];
  legacy: { expenses: number; recurring: number };
}
export interface PayrollMonth { month: string; employees: number; total: number; recorded: number | null }

// ── Leads ─────────────────────────────────────────────────────────────────────

export const useLeads = () => useQuery({ queryKey: ['finance', 'leads'], queryFn: () => financeFetch<LeadsData>('/api/finance/leads'), retry: false });
export const useLead = (id: string | null) => useQuery({
  queryKey: ['finance', 'lead', id], enabled: !!id, retry: false,
  queryFn: () => financeFetch<Lead & { activities: LeadActivity[] }>(`/api/finance/leads/${id}`),
});

function useFinanceMutation<I, O>(fn: (i: I) => Promise<O>, ok?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['finance'] }); if (ok) toast.success(ok); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export const useCreateLead = () => useFinanceMutation((b: Record<string, unknown>) => financeFetch<Lead>('/api/finance/leads', send('POST', b)), 'Lead added');
export const useUpdateLead = () => useFinanceMutation(({ id, ...b }: { id: string } & Record<string, unknown>) => financeFetch<Lead>(`/api/finance/leads/${id}`, send('PATCH', b)));
export const useDeleteLead = () => useFinanceMutation((id: string) => financeFetch<unknown>(`/api/finance/leads/${id}`, send('DELETE')), 'Lead deleted');
export const useAddActivity = () => useFinanceMutation(({ id, ...b }: { id: string } & Record<string, unknown>) => financeFetch<unknown>(`/api/finance/leads/${id}/activity`, send('POST', b)), 'Saved');
export const useConvertLead = () => useFinanceMutation((id: string) => financeFetch<{ name: string }>(`/api/finance/leads/${id}/convert`, send('POST')), 'Added to the Client Directory');

// ── "Add to sales funnel?" suggestions ─────────────────────────────────────

export interface SalesSuggestion {
  id: string; brand: string; email: string | null; stage: string; leadId: string | null; updatedAt: string;
  signals: { ref: string; kind: 'INVITE' | 'PROPOSAL' | 'MINUTES' | 'TASK' | 'MAIL'; text: string; at: string; link: string | null }[];
}
export const useSalesSuggestions = (enabled: boolean) => useQuery({ queryKey: ['finance', 'suggestions'], enabled, retry: false, queryFn: () => financeFetch<SalesSuggestion[]>('/api/finance/leads/suggestions') });
export const useDecideSuggestion = () => useFinanceMutation(({ id, ...b }: { id: string; action: 'add' | 'dismiss'; brand?: string; stage?: string }) => financeFetch<unknown>(`/api/finance/leads/suggestions/${id}`, send('POST', b)));
export const useAddFinalProposal = () => useFinanceMutation((b: Record<string, unknown>) => financeFetch<{ result: string; leadId: string; brand: string; stage: string; valueInr: number; terms: string }>('/api/finance/leads/final-proposal', send('POST', b)), 'Final proposal added to the sales funnel');
export const useScanSuggestions = () => useFinanceMutation((_: void) => financeFetch<{ signals: number; suggested: unknown[]; moved: unknown[]; added: unknown[] }>('/api/finance/leads/suggestions', send('POST')));

// ── Overview, ledger, salaries ──────────────────────────────────────────────

export const useDashboard = () => useQuery({ queryKey: ['finance', 'dashboard'], queryFn: () => financeFetch<Dashboard>('/api/finance/dashboard'), retry: false });

export const useLedger = (month: string, direction: string, category: string) => useQuery({
  queryKey: ['finance', 'ledger', month, direction, category], retry: false,
  queryFn: () => financeFetch<LedgerData>(`/api/finance/ledger?${new URLSearchParams({ ...(month ? { month } : {}), ...(direction ? { direction } : {}), ...(category ? { category } : {}) })}`),
});
export const useCreateLedger = () => useFinanceMutation((b: Record<string, unknown>) => financeFetch<LedgerRow>('/api/finance/ledger', send('POST', b)), 'Saved to the ledger and Drive');
export const useUpdateLedger = () => useFinanceMutation(({ id, ...b }: { id: string } & Record<string, unknown>) => financeFetch<LedgerRow>(`/api/finance/ledger/${id}`, send('PATCH', b)), 'Entry updated');
export const useDeleteLedger = () => useFinanceMutation((id: string) => financeFetch<unknown>(`/api/finance/ledger/${id}`, send('DELETE')), 'Entry deleted (its files are in the Drive bin)');
export const useUploadReceipt = () => useFinanceMutation(async ({ id, file }: { id: string; file: File }) => {
  const form = new FormData();
  form.append('file', file);
  return financeFetch<LedgerRow>(`/api/finance/ledger/${id}/receipts`, { method: 'POST', body: form });
}, 'File saved to Drive');
export const useRemoveReceipt = () => useFinanceMutation(({ id, fileId }: { id: string; fileId: string }) => financeFetch<LedgerRow>(`/api/finance/ledger/${id}/receipts?fileId=${encodeURIComponent(fileId)}`, send('DELETE')), 'File removed');

export const usePayrollMonths = () => useQuery({ queryKey: ['finance', 'payroll'], queryFn: () => financeFetch<PayrollMonth[]>('/api/finance/payroll'), retry: false });
export const useRecordPayroll = () => useFinanceMutation((month: string) => financeFetch<LedgerRow>('/api/finance/payroll', send('POST', { month })), 'Salaries added to the ledger');
export const useImportLegacy = () => useFinanceMutation((_: void) => financeFetch<{ expenses: number; recurring: number }>('/api/finance/legacy', send('POST')), 'Moved to Drive');

// ── Regular payments (subscriptions, auto-pay, EMIs) ─────────────────────────

export const useSubscriptions = () => useQuery({ queryKey: ['finance', 'subscriptions'], queryFn: () => financeFetch<SubscriptionsData>('/api/finance/subscriptions'), retry: false });
export const useCreateSubscription = () => useFinanceMutation((b: Record<string, unknown>) => financeFetch<Subscription>('/api/finance/subscriptions', send('POST', b)), 'Saved');
export const useUpdateSubscription = () => useFinanceMutation(({ id, ...b }: { id: string } & Record<string, unknown>) => financeFetch<Subscription>(`/api/finance/subscriptions/${id}`, send('PATCH', b)), 'Updated');
export const useDeleteSubscription = () => useFinanceMutation((id: string) => financeFetch<unknown>(`/api/finance/subscriptions/${id}`, send('DELETE')), 'Deleted');
export const usePaySubscription = () => useFinanceMutation((id: string) => financeFetch<Subscription>(`/api/finance/subscriptions/${id}/pay`, send('POST', {})), 'Marked paid and added to the ledger');
