'use client';

/**
 * Client approvals (Vineeth, 27 Dec 2026): every approval link sent to a brand, across brands, in one place. A KAM
 * sees their own brands; admins see all. New requests are made on the brand's own page or from Planning.
 */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { Loader2, Paperclip } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errBody } from '@/lib/errBody';
import { card, muted, btn, Chip, type Tone } from '@/components/brands/ui';
import { requestState, type RequestState } from '@/lib/approvalRequestRules';
import { KIND_LABEL } from '@/components/clients/ClientApprovals';
import type { ApprovalRequestRow } from '@/hooks/useApprovalRequests';

type Row = ApprovalRequestRow & { clientName: string };
const STATE: Record<RequestState, { label: string; t: Tone }> = {
  OPEN: { label: 'Waiting', t: 'warn' }, APPROVED: { label: 'Approved', t: 'good' }, CHANGES: { label: 'Changes asked', t: 'warn' },
  REJECTED: { label: 'Rejected', t: 'bad' }, EXPIRED: { label: 'Expired', t: 'plain' }, REVOKED: { label: 'Withdrawn', t: 'plain' },
};
const stateOf = (r: Row) => requestState({ decision: r.decision, revokedAt: r.revokedAt ? new Date(r.revokedAt) : null, expiresAt: new Date(r.expiresAt) });
const FILTERS = [['waiting', 'Waiting'], ['answered', 'Answered'], ['all', 'All']] as const;

export default function ClientApprovalsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['approval-requests', 'all'], staleTime: 30_000, refetchInterval: 60_000,
    queryFn: async () => {
      const res = await fetch('/api/approval-requests');
      if (!res.ok) throw new Error((await errBody(res)).error || 'Could not load the approval requests');
      return ((await res.json()) as { data: Row[] }).data;
    },
  });
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('waiting');
  const [kind, setKind] = useState('');
  const [client, setClient] = useState('');
  const clients = useMemo(() => [...new Map((data ?? []).map((r) => [r.clientId, r.clientName])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [data]);
  const rows = (data ?? []).filter((r) => {
    const s = stateOf(r);
    return (filter === 'all' || (filter === 'waiting' ? s === 'OPEN' : s === 'APPROVED' || s === 'REJECTED' || s === 'CHANGES')) && (!kind || (r.kind ?? 'GENERAL') === kind) && (!client || r.clientId === client);
  });
  const waiting = (data ?? []).filter((r) => stateOf(r) === 'OPEN').length;
  const sel = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-white/15 dark:bg-white/5 dark:text-white';

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Client approvals</h1>
        <p className={muted}>Every approval link sent to a brand: event plans, monthly plans, POs and replenishment, and anything else. {waiting} waiting for an answer. To send a new one, open the brand (Clients → the brand → Approvals) or use Planning.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([k, label]) => <button key={k} type="button" onClick={() => setFilter(k)} className={cn(btn, filter === k && 'border-[#2B246D] bg-[#2B246D] text-white hover:bg-[#2B246D] dark:bg-[#7A71CF]')}>{label}</button>)}
        <select className={sel} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">Every type</option>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          <option value="GENERAL">General</option>
        </select>
        <select className={sel} value={client} onChange={(e) => setClient(e.target.value)} aria-label="Brand">
          <option value="">Every brand</option>
          {clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      {isLoading && <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>}
      {error && <p className={cn(card, 'text-sm text-red-600')}>{(error as Error).message}</p>}
      {data && (
        <ul className={cn(card, 'divide-y divide-gray-100 p-0 dark:divide-white/5')}>
          {rows.map((r) => {
            const s = stateOf(r), answered = s === 'APPROVED' || s === 'REJECTED' || s === 'CHANGES';
            return (
              <li key={r.id}>
                <Link href={`/clients/${r.clientId}?tab=approvals`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.03]">
                  <Chip t={STATE[s].t}>{STATE[s].label}</Chip>
                  <span className="min-w-[200px] flex-1">
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">{r.clientName} · {r.title}</span>
                    <span className={cn(muted, 'block')}>
                      {answered ? `${r.approverName ?? 'Client'} answered ${formatDistanceToNow(parseISO(r.decidedAt!), { addSuffix: true })}${r.comment ? `: "${r.comment.slice(0, 120)}"` : ''}` : `Sent ${formatDistanceToNow(parseISO(r.createdAt), { addSuffix: true })}${r.sentToName ? ` to ${r.sentToName}` : ''} by ${r.createdBy ?? 'Backbone'}${s === 'OPEN' ? (r.firstViewedAt ? ` · opened ${r.viewCount}×` : ' · not opened yet') : ''}`}
                    </span>
                  </span>
                  {r.kind && <Chip t="plain">{KIND_LABEL[r.kind]}</Chip>}
                  {r.files.length > 0 && <span className="flex items-center gap-1 text-xs text-gray-400"><Paperclip className="h-3.5 w-3.5" />{r.files.length}</span>}
                </Link>
              </li>
            );
          })}
          {!rows.length && <li className="px-4 py-8 text-center text-sm text-gray-500">Nothing here.</li>}
        </ul>
      )}
    </div>
  );
}
