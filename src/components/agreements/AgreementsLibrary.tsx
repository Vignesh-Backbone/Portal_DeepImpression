'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown, FileSignature, FileText, Loader2, Paperclip, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BTN, BTN_GHOST, INPUT } from '@/components/finance/ui';
import { STATUSES, STATUS_LABEL, type AgreementStatus } from '@/lib/agreements/types';
import { cn } from '@/lib/utils';
import { AccessButton } from './access';

export interface AgreementRow {
  id: string; clientName: string; country: string; status: AgreementStatus; version: number; notes: string | null;
  signedFileName: string | null; signedAt: string | null; createdByName: string; updatedByName: string | null; createdAt: string; updatedAt: string;
}

const TONE: Record<AgreementStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200',
  SENT: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  SIGNED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  ENDED: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
};

export function StatusPill({ s }: { s: AgreementStatus }) {
  return <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', TONE[s])}>{STATUS_LABEL[s]}</span>;
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export function AgreementsLibrary() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'ALL' | AgreementStatus>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [attachFor, setAttachFor] = useState<string | null>(null);

  const { data = [], isLoading } = useQuery({
    queryKey: ['agreements'],
    queryFn: async (): Promise<AgreementRow[]> => {
      const res = await fetch('/api/agreements');
      return ((await res.json()) as { data?: AgreementRow[] }).data ?? [];
    },
  });

  const rows = data.filter((r) => (status === 'ALL' || r.status === status) && r.clientName.toLowerCase().includes(q.trim().toLowerCase()));

  async function setRowStatus(id: string, s: AgreementStatus) {
    setBusyId(id);
    const res = await fetch(`/api/agreements/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: s }) });
    setBusyId(null);
    if (!res.ok) { toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not update.'); return; }
    await qc.invalidateQueries({ queryKey: ['agreements'] });
  }

  async function remove(r: AgreementRow) {
    if (!window.confirm(`Delete the agreement for ${r.clientName}? This removes it from the portal for good and cannot be undone.`)) return;
    setBusyId(r.id);
    const res = await fetch(`/api/agreements/${r.id}`, { method: 'DELETE' });
    setBusyId(null);
    if (!res.ok) { toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not delete.'); return; }
    toast.success('Agreement deleted');
    await qc.invalidateQueries({ queryKey: ['agreements'] });
  }

  async function attach(file: File) {
    if (!attachFor) return;
    const id = attachFor;
    setBusyId(id);
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/agreements/${id}/signed`, { method: 'POST', body: fd });
    setBusyId(null);
    setAttachFor(null);
    if (!res.ok) { toast.error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Upload failed.'); return; }
    toast.success('Signed copy attached. The agreement is now marked Signed.');
    await qc.invalidateQueries({ queryKey: ['agreements'] });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input className={cn(INPUT, 'pl-9')} placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={cn(INPUT, 'w-auto')} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="ALL">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <AccessButton />
        <Link href="/agreements/new" className={BTN}><Plus className="h-4 w-4" /> New agreement</Link>
      </div>

      <input ref={fileRef} type="file" accept=".pdf,.docx,image/png,image/jpeg" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attach(f); }} />

      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-2">
        {isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center">
            <FileSignature className="mx-auto h-8 w-8 text-gray-300" />
            <p className="mt-2 text-sm text-gray-500">{data.length ? 'No agreements match.' : 'No agreements yet. Press "New agreement" to make the first one.'}</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
              <tr><th className="px-4 py-3">Client</th><th className="px-4 py-3">Master</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3 text-right">Files</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <Link href={`/agreements/${r.id}`} className="font-medium text-gray-900 hover:text-brand dark:text-white">{r.clientName}</Link>
                    {r.version > 1 && <span className="ml-2 text-xs text-gray-400">v{r.version}</span>}
                    {r.notes && <p className="mt-0.5 line-clamp-1 text-xs text-gray-400">{r.notes}</p>}
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-violet-200/70">{r.country === 'IN' ? 'India' : 'UAE'}</td>
                  <td className="px-4 py-3">
                    <select disabled={busyId === r.id} value={r.status} onChange={(e) => setRowStatus(r.id, e.target.value as AgreementStatus)} aria-label="Status"
                      className={cn('cursor-pointer rounded-full border-0 py-0.5 pl-2 pr-7 text-xs font-medium focus:ring-2 focus:ring-brand', TONE[r.status])}>
                      {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-gray-500">{fmt(r.updatedAt)}<p className="text-xs text-gray-400">by {r.updatedByName ?? r.createdByName}</p></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <a className={BTN_GHOST} href={`/api/agreements/${r.id}/download?format=docx`}><FileDown className="h-4 w-4" /> Word</a>
                      <a className={BTN_GHOST} href={`/api/agreements/${r.id}/download?format=pdf`}><FileText className="h-4 w-4" /> PDF</a>
                      {r.signedFileName
                        ? <a className={BTN_GHOST} href={`/api/agreements/${r.id}/signed`} title={r.signedFileName}><FileSignature className="h-4 w-4" /> Signed</a>
                        : <button className={BTN_GHOST} disabled={busyId === r.id} onClick={() => { setAttachFor(r.id); fileRef.current?.click(); }}>{busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Attach signed</button>}
                      {r.status !== 'SIGNED' && <button className={cn(BTN_GHOST, 'px-2')} disabled={busyId === r.id} onClick={() => remove(r)} aria-label="Delete"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
