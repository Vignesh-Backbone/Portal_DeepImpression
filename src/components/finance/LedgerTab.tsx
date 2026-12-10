'use client';

import { useRef, useState } from 'react';
import { Loader2, Paperclip, Pencil, Plus, Trash2, Users, X, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '@/lib/finance/subscriptions';
import { istDayKey } from '@/lib/recurringSchedule';
import {
  useCreateLedger, useDeleteLedger, useLedger, usePayrollMonths, useRecordPayroll, useRemoveReceipt, useUpdateLedger, useUploadReceipt, type LedgerRow,
} from '@/hooks/useFinance';
import { BTN, BTN_GHOST, Field, INPUT, Modal, StatCard, inr } from '@/components/finance/ui';

const niceDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const SOURCE_LABEL: Record<string, string> = { MANUAL: '', RECURRING: 'Regular payment', PAYROLL: 'Payroll', INVOICE: 'Invoice' };

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"><div className="h-full rounded-full" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%`, backgroundColor: color }} /></div>;
}

// ── Add / edit an entry ───────────────────────────────────────────────────────

function EntryModal({ initial, onClose }: { initial?: LedgerRow; onClose: () => void }) {
  const create = useCreateLedger();
  const update = useUpdateLedger();
  const [f, setF] = useState({
    direction: initial?.direction ?? 'OUT', date: initial?.date ?? istDayKey(), amount: initial ? String(initial.amount) : '',
    category: initial?.category ?? EXPENSE_CATEGORIES[0], party: initial?.party ?? '', method: initial?.method ?? '', gst: initial?.gst != null ? String(initial.gst) : '', note: initial?.note ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const cats: readonly string[] = f.direction === 'IN' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const busy = create.isPending || update.isPending;
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = { direction: f.direction, date: f.date, amount: Number(f.amount), category: f.category, party: f.party || null, method: f.method || null, gst: f.gst === '' ? null : Number(f.gst), note: f.note || null };
    if (initial) update.mutate({ id: initial.id, ...body }, { onSuccess: onClose });
    else create.mutate(body, { onSuccess: onClose });
  }
  return (
    <Modal title={initial ? 'Edit entry' : 'Add to the ledger'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex rounded-lg border border-gray-200 overflow-hidden dark:border-violet-900/40">
          {(['OUT', 'IN'] as const).map((d) => (
            <button key={d} type="button" onClick={() => setF((p) => ({ ...p, direction: d, category: (d === 'IN' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)[0] }))}
              className={cn('flex-1 py-2 text-sm font-medium', f.direction === d ? (d === 'IN' ? 'bg-green-600 text-white' : 'bg-brand text-white') : 'text-gray-600 hover:bg-gray-50 dark:text-violet-300/55')}>
              {d === 'IN' ? 'Money in (received)' : 'Money out (paid)'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Date"><input type="date" value={f.date} onChange={set('date')} className={`${INPUT} dark:[color-scheme:dark]`} required /></Field>
          <Field label="Amount (₹) *" hint="Including GST"><input type="number" min={0} step="0.01" value={f.amount} onChange={set('amount')} className={INPUT} required /></Field>
          <Field label="Category"><select value={f.category} onChange={set('category')} className={INPUT}>{cats.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label={f.direction === 'IN' ? 'Received from' : 'Paid to'}><input value={f.party} onChange={set('party')} className={INPUT} /></Field>
          <Field label="By"><input value={f.method} onChange={set('method')} className={INPUT} placeholder="UPI, card, bank, cash…" /></Field>
          <Field label="GST part (₹)"><input type="number" min={0} step="0.01" value={f.gst} onChange={set('gst')} className={INPUT} /></Field>
        </div>
        <Field label="Note"><textarea rows={2} value={f.note} onChange={set('note')} className={`${INPUT} resize-none`} /></Field>
        <p className="text-xs text-gray-400">Saved as a file in your Google Drive. You can attach the bill or receipt after saving.</p>
        <div className="flex justify-end"><button type="submit" disabled={busy || !f.amount} className={BTN}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save</button></div>
      </form>
    </Modal>
  );
}

// ── Receipts ──────────────────────────────────────────────────────────────────

function ReceiptsModal({ row, onClose }: { row: LedgerRow; onClose: () => void }) {
  const upload = useUploadReceipt();
  const remove = useRemoveReceipt();
  const input = useRef<HTMLInputElement>(null);
  const files = row.attachments ?? [];
  return (
    <Modal title={`Bills and receipts · ${niceDay(row.date)} · ${inr(row.amount)}`} onClose={onClose}>
      <div className="space-y-4">
        {files.length === 0 ? <p className="text-sm text-gray-400">Nothing attached yet.</p> : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-violet-900/30 dark:border-violet-900/40">
            {files.map((a) => (
              <li key={a.fileId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Paperclip className="h-4 w-4 text-gray-400" />
                <span className="flex-1 truncate text-gray-800 dark:text-gray-100">{a.name}</span>
                <span className="text-xs text-gray-400">{Math.max(1, Math.round(a.size / 1024))} KB</span>
                <a href={`/api/finance/ledger/${row.id}/file?fileId=${encodeURIComponent(a.fileId)}`} target="_blank" rel="noreferrer" className="text-brand" aria-label="Open"><ExternalLink className="h-4 w-4" /></a>
                <button className="text-gray-400 hover:text-red-600" aria-label="Remove" disabled={remove.isPending} onClick={() => { if (confirm(`Remove ${a.name}? It goes to the Drive bin.`)) remove.mutate({ id: row.id, fileId: a.fileId }, { onSuccess: onClose }); }}><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div>
          <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate({ id: row.id, file }, { onSuccess: onClose }); if (input.current) input.current.value = ''; }} />
          <button className={BTN} disabled={upload.isPending || files.length >= 10} onClick={() => input.current?.click()}>{upload.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Attach a file</button>
          <p className="mt-2 text-xs text-gray-400">PDF, JPG, PNG or WebP, up to 8 MB. Saved to Drive; only its id is kept in the database.</p>
        </div>
      </div>
    </Modal>
  );
}

// ── Salaries from payroll ─────────────────────────────────────────────────────

function SalariesModal({ onClose }: { onClose: () => void }) {
  const { data, isLoading } = usePayrollMonths();
  const record = useRecordPayroll();
  return (
    <Modal title="Add salaries from payroll" onClose={onClose}>
      <p className="mb-4 text-sm text-gray-600 dark:text-violet-200/70">Adds each month&apos;s published payslips (net pay) as one &quot;Salaries &amp; stipends&quot; entry. A month is only ever counted once; adding it again refreshes the amount.</p>
      {isLoading ? <Loader2 className="h-5 w-5 animate-spin text-brand" /> : !data || data.length === 0 ? <p className="text-sm text-gray-400">No payslips have been published yet.</p> : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-violet-900/30 dark:border-violet-900/40">
          {data.map((m) => (
            <li key={m.month} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="w-36 font-medium text-gray-900 dark:text-white">{monthLabel(m.month)}</span>
              <span className="flex-1 text-gray-500">{m.employees} payslip{m.employees === 1 ? '' : 's'} · <span className="tabular-nums text-gray-900 dark:text-white">{inr(m.total)}</span></span>
              {m.recorded != null && m.recorded === m.total ? <span className="text-xs font-medium text-green-600">In the ledger</span> : (
                <button className={BTN_GHOST} disabled={record.isPending || m.employees === 0} onClick={() => record.mutate(m.month)}>{m.recorded != null ? 'Refresh' : 'Add'}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ── The tab ───────────────────────────────────────────────────────────────────

export function LedgerTab() {
  const [month, setMonth] = useState(istDayKey().slice(0, 7));
  const [direction, setDirection] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<LedgerRow | 'new' | null>(null);
  const [receipts, setReceipts] = useState<string | null>(null);
  const [salaries, setSalaries] = useState(false);
  const { data, isLoading } = useLedger(month, direction, category);
  const del = useDeleteLedger();
  const receiptRow = data?.entries.find((e) => e.id === receipts) ?? null;
  const allCats = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${INPUT} w-44 dark:[color-scheme:dark]`} />
        <button className={BTN_GHOST} onClick={() => setMonth('')}>All time</button>
        <div className="flex rounded-lg border border-gray-200 dark:border-violet-900/40 overflow-hidden text-sm">
          {([['', 'All'], ['IN', 'Money in'], ['OUT', 'Money out']] as const).map(([v, l]) => (
            <button key={v} onClick={() => setDirection(v)} className={cn('px-3 py-2 font-medium', direction === v ? 'bg-brand text-white' : 'text-gray-600 hover:bg-gray-50 dark:text-violet-300/55')}>{l}</button>
          ))}
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${INPUT} w-52`}><option value="">All categories</option>{allCats.map((c) => <option key={c}>{c}</option>)}</select>
        <div className="flex-1" />
        <button className={BTN_GHOST} onClick={() => setSalaries(true)}><Users className="h-4 w-4" /> Add salaries</button>
        <button className={BTN} onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Add entry</button>
      </div>

      {isLoading || !data ? <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div> : (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <StatCard label="Money in" value={inr(data.totals.in)} tone="text-green-600" />
            <StatCard label="Money out" value={inr(data.totals.out)} />
            <StatCard label="Difference" value={inr(data.totals.net)} tone={data.totals.net < 0 ? 'text-red-600' : undefined} note={month ? monthLabel(month) : 'All time'} />
            <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Biggest categories</p>
              <div className="space-y-1.5">{data.byCategory.slice(0, 3).map((c) => (
                <div key={c.category} className="grid grid-cols-[6rem_1fr_4.5rem] items-center gap-2 text-xs"><span className="truncate text-gray-600 dark:text-violet-200/70">{c.category}</span><Bar value={c.amount} max={data.byCategory[0].amount} color="var(--color-brand)" /><span className="text-right tabular-nums">{inr(c.amount)}</span></div>
              ))}{data.byCategory.length === 0 && <p className="text-xs text-gray-400">Nothing yet.</p>}</div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:border-violet-900/40 dark:bg-surface-dark-3/50 dark:text-violet-300/55">
                <tr><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">Category</th><th className="px-4 py-3 text-left">Party</th><th className="px-4 py-3 text-left">Note</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3" /></tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-violet-900/25">
                {data.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-700 dark:text-violet-200/70">{niceDay(e.date)}</td>
                    <td className="px-4 py-3 text-gray-900 dark:text-white">{e.category}{SOURCE_LABEL[e.source] && <span className="ml-2 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{SOURCE_LABEL[e.source]}</span>}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-violet-200/70">{e.party ?? '—'}</td>
                    <td className="max-w-[14rem] truncate px-4 py-3 text-gray-500" title={e.note ?? ''}>{e.note ?? ''}</td>
                    <td className={cn('px-4 py-3 text-right font-medium tabular-nums', e.direction === 'IN' ? 'text-green-600' : 'text-gray-900 dark:text-white')}>{e.direction === 'IN' ? '+' : '−'}{inr(e.amount)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button className="inline-flex items-center gap-1 p-1.5 text-gray-400 hover:text-brand" onClick={() => setReceipts(e.id)} aria-label="Bills and receipts"><Paperclip className="h-4 w-4" />{(e.attachments?.length ?? 0) > 0 && <span className="text-xs">{e.attachments!.length}</span>}</button>
                      {e.source === 'MANUAL' && <button className="p-1.5 text-gray-400 hover:text-brand" onClick={() => setEditing(e)} aria-label="Edit"><Pencil className="h-4 w-4" /></button>}
                      <button className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Delete" onClick={() => { if (confirm('Delete this entry? Its file and receipts go to the Drive bin.')) del.mutate(e.id); }}><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
                {data.entries.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400">Nothing recorded for this period.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {editing && <EntryModal initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {receiptRow && <ReceiptsModal row={receiptRow} onClose={() => setReceipts(null)} />}
      {salaries && <SalariesModal onClose={() => setSalaries(false)} />}
    </div>
  );
}
