'use client';

import { useState } from 'react';
import { Check, Loader2, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CYCLE_LABEL, EXPENSE_CATEGORIES, KIND_LABEL, daysUntil, emiProgress, kindOf, monthlyEquivalent, type Cycle, type RecurKind,
} from '@/lib/finance/subscriptions';
import { istDayKey } from '@/lib/recurringSchedule';
import { useCreateSubscription, useDeleteSubscription, usePaySubscription, useSubscriptions, useUpdateSubscription, type Subscription } from '@/hooks/useFinance';
import { BTN, BTN_GHOST, Field, INPUT, Modal, StatCard, inr } from '@/components/finance/ui';

const niceDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortMonth = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });
const KINDS = Object.keys(KIND_LABEL) as RecurKind[];
const DEFAULT_CATEGORY: Record<RecurKind, string> = { SUBSCRIPTION: 'Software & subscriptions', AUTOPAY: 'Software & subscriptions', EMI: 'Loan & EMI', RENT: 'Rent', INSURANCE: 'Insurance', OTHER: 'Other' };

function Bar({ value, max }: { value: number; max: number }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"><div className="h-full rounded-full bg-brand" style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }} /></div>;
}

function PaymentModal({ initial, onClose }: { initial?: Subscription; onClose: () => void }) {
  const create = useCreateSubscription();
  const update = useUpdateSubscription();
  const [f, setF] = useState({
    kind: kindOf(initial?.kind) as RecurKind, name: initial?.name ?? '', vendor: initial?.vendor ?? '', category: initial?.category ?? DEFAULT_CATEGORY.SUBSCRIPTION,
    amount: initial ? String(initial.amount) : '', cycle: (initial?.cycle ?? 'MONTHLY') as Cycle, nextRenewal: initial?.nextRenewal ?? istDayKey(),
    autoRenew: initial?.autoRenew ?? true, remindDaysBefore: String(initial?.remindDaysBefore ?? 7), notes: initial?.notes ?? '',
    emiTotal: initial?.emiTotal != null ? String(initial.emiTotal) : '', emiPaid: initial?.emiPaid != null ? String(initial.emiPaid) : '0', paymentMethod: initial?.paymentMethod ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const busy = create.isPending || update.isPending;
  const isEmi = f.kind === 'EMI';
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      kind: f.kind, name: f.name, vendor: f.vendor || null, category: f.category, amount: Number(f.amount), cycle: f.cycle, nextRenewal: f.nextRenewal, autoRenew: f.autoRenew,
      remindDaysBefore: Number(f.remindDaysBefore), notes: f.notes || null, paymentMethod: f.paymentMethod || null,
      ...(isEmi ? { emiTotal: Number(f.emiTotal), emiPaid: Number(f.emiPaid || 0) } : { emiTotal: null, emiPaid: null }),
    };
    if (initial) update.mutate({ id: initial.id, ...body }, { onSuccess: onClose });
    else create.mutate(body, { onSuccess: onClose });
  }
  return (
    <Modal title={initial ? 'Edit regular payment' : 'Add a regular payment'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k} type="button" onClick={() => setF((p) => ({ ...p, kind: k, category: DEFAULT_CATEGORY[k] }))}
              className={cn('rounded-full border px-3 py-1 text-xs font-medium', f.kind === k ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-300/55')}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name *"><input value={f.name} onChange={set('name')} className={INPUT} placeholder={isEmi ? 'Car EMI' : 'Claude, Google Workspace…'} required /></Field>
          <Field label={isEmi ? 'Bank / lender' : 'Company'}><input value={f.vendor} onChange={set('vendor')} className={INPUT} /></Field>
          <Field label={isEmi ? 'EMI amount (₹) *' : 'Cost (₹) *'} hint="Each time it is paid"><input type="number" min={0} step="0.01" value={f.amount} onChange={set('amount')} className={INPUT} required /></Field>
          <Field label="Paid"><select value={f.cycle} onChange={set('cycle')} className={INPUT}>{(Object.keys(CYCLE_LABEL) as Cycle[]).map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}</select></Field>
          <Field label="Next payment date"><input type="date" value={f.nextRenewal} onChange={set('nextRenewal')} className={`${INPUT} dark:[color-scheme:dark]`} required /></Field>
          <Field label="Remind me"><select value={f.remindDaysBefore} onChange={set('remindDaysBefore')} className={INPUT}>{[0, 1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 0 ? 'On the day' : `${d} day${d === 1 ? '' : 's'} before`}</option>)}</select></Field>
          {isEmi && <Field label="Instalments in all *"><input type="number" min={1} value={f.emiTotal} onChange={set('emiTotal')} className={INPUT} required /></Field>}
          {isEmi && <Field label="Already paid"><input type="number" min={0} value={f.emiPaid} onChange={set('emiPaid')} className={INPUT} /></Field>}
          <Field label="Category"><select value={f.category} onChange={set('category')} className={INPUT}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Paid from"><input value={f.paymentMethod} onChange={set('paymentMethod')} className={INPUT} placeholder="HDFC card, auto-debit…" /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-violet-200/70"><input type="checkbox" checked={f.autoRenew} onChange={(e) => setF((p) => ({ ...p, autoRenew: e.target.checked }))} /> Paid automatically (auto-debit / auto-renew)</label>
        <Field label="Notes"><textarea rows={2} value={f.notes} onChange={set('notes')} className={`${INPUT} resize-none`} placeholder="Account number last digits, how to cancel…" /></Field>
        <p className="text-xs text-gray-400">Do not put passwords here. Keep logins in Passwords.</p>
        <div className="flex justify-end"><button type="submit" disabled={busy || !f.name.trim() || !f.amount} className={BTN}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save</button></div>
      </form>
    </Modal>
  );
}

export function RecurringTab() {
  const { data, isLoading } = useSubscriptions();
  const [kind, setKind] = useState<'ALL' | RecurKind>('ALL');
  const [editing, setEditing] = useState<Subscription | 'new' | null>(null);
  const pay = usePaySubscription();
  const update = useUpdateSubscription();
  const del = useDeleteSubscription();

  if (isLoading || !data) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  const rows = data.subscriptions.filter((s) => kind === 'ALL' || kindOf(s.kind) === kind);
  const maxMonth = Math.max(...data.forecast.map((m) => m.total), 1);
  const emiLeft = data.subscriptions.filter((s) => s.status === 'ACTIVE').reduce((n, s) => n + (emiProgress(s)?.outstanding ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Per month" value={inr(data.totals.monthly)} note="All active, averaged" />
        <StatCard label="Per year" value={inr(data.totals.yearly)} />
        <StatCard label="Active" value={String(data.totals.activeCount)} />
        <StatCard label="EMI still to pay" value={inr(emiLeft)} note="Across all EMIs" />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(['ALL', ...KINDS] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', kind === k ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-300/55')}>{k === 'ALL' ? 'All' : KIND_LABEL[k]}</button>
          ))}
        </div>
        <div className="flex-1" />
        <button className={BTN} onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> Add payment</button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
        <table className="w-full text-sm">
          <thead className="border-b border-gray-100 bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:border-violet-900/40 dark:bg-surface-dark-3/50 dark:text-violet-300/55">
            <tr><th className="px-4 py-3 text-left">Payment</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3 text-left">Paid</th><th className="px-4 py-3 text-left">Next</th><th className="px-4 py-3 text-left">Status</th><th className="px-4 py-3" /></tr>
          </thead>
          <tbody className="divide-y divide-gray-50 dark:divide-violet-900/25">
            {rows.map((s) => {
              const d = daysUntil(data.today, s.nextRenewal);
              const late = s.status === 'ACTIVE' && d < 0;
              const emi = emiProgress(s);
              return (
                <tr key={s.id} className={cn(s.status !== 'ACTIVE' && 'opacity-60')}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900 dark:text-white">{s.name} <span className="ml-1 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{KIND_LABEL[kindOf(s.kind)]}</span></p>
                    <p className="text-xs text-gray-400">{s.vendor ?? s.category}{s.paymentMethod ? ` · ${s.paymentMethod}` : ''}{s.autoRenew ? ' · auto' : ''}</p>
                    {emi && <p className="mt-0.5 text-xs text-gray-500">{emi.paid} of {emi.total} paid · {inr(emi.outstanding)} left</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-900 dark:text-white">{inr(s.amount)}<p className="text-xs text-gray-400">{inr(monthlyEquivalent(s.amount, s.cycle))}/mo</p></td>
                  <td className="px-4 py-3 text-gray-700 dark:text-violet-200/70">{CYCLE_LABEL[s.cycle]}</td>
                  <td className="px-4 py-3">
                    <p className="text-gray-900 dark:text-white">{niceDay(s.nextRenewal)}</p>
                    {s.status === 'ACTIVE' && <p className={cn('text-xs', late ? 'font-semibold text-red-600' : d <= 7 ? 'text-amber-600' : 'text-gray-400')}>{late ? `${-d} day${d === -1 ? '' : 's'} overdue` : d === 0 ? 'Today' : `in ${d} day${d === 1 ? '' : 's'}`}</p>}
                  </td>
                  <td className="px-4 py-3"><span className={cn('rounded px-2 py-0.5 text-xs font-semibold', s.status === 'ACTIVE' ? 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-400' : s.status === 'PAUSED' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-500')}>{({ ACTIVE: 'Active', PAUSED: 'Paused', CANCELLED: 'Cancelled', ENDED: 'Paid off' } as const)[s.status]}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {s.status === 'ACTIVE' && <button className="p-1.5 text-gray-400 hover:text-green-600" title="Mark this payment as made" aria-label="Mark paid" disabled={pay.isPending} onClick={() => { if (confirm(`Record ${s.name} (${inr(s.amount)}) as paid and move to the next date?`)) pay.mutate(s.id); }}><Check className="h-4 w-4" /></button>}
                    {s.status === 'ACTIVE' && <button className="p-1.5 text-gray-400 hover:text-amber-600" title="Pause" aria-label="Pause" onClick={() => update.mutate({ id: s.id, status: 'PAUSED' })}><Pause className="h-4 w-4" /></button>}
                    {s.status === 'PAUSED' && <button className="p-1.5 text-gray-400 hover:text-green-600" title="Resume" aria-label="Resume" onClick={() => update.mutate({ id: s.id, status: 'ACTIVE' })}><Play className="h-4 w-4" /></button>}
                    {(s.status === 'ACTIVE' || s.status === 'PAUSED') && <button className="px-1.5 text-xs text-gray-400 hover:text-red-600" onClick={() => { if (confirm(`Mark ${s.name} as cancelled?`)) update.mutate({ id: s.id, status: 'CANCELLED' }); }}>Cancel</button>}
                    <button className="p-1.5 text-gray-400 hover:text-brand" aria-label="Edit" onClick={() => setEditing(s)}><Pencil className="h-4 w-4" /></button>
                    <button className="p-1.5 text-gray-400 hover:text-red-600" aria-label="Delete" onClick={() => { if (confirm(`Delete ${s.name}? Payments already recorded stay in the ledger.`)) del.mutate(s.id); }}><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400">Nothing here yet. Add subscriptions, auto-pay (Claude, Google Workspace), EMIs, rent and insurance with their payment dates.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
        <p className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">What falls due, month by month (next 12 months)</p>
        <div className="space-y-2">
          {data.forecast.map((m) => (
            <div key={m.month} className="grid grid-cols-[4rem_1fr_6rem] items-center gap-3 text-sm" title={m.renewals.map((r) => `${r.name} ${inr(r.amount)}`).join(', ')}>
              <span className="text-gray-600 dark:text-violet-200/70">{shortMonth(m.month)} {m.month.slice(2, 4)}</span><Bar value={m.total} max={maxMonth} /><span className="text-right tabular-nums text-gray-900 dark:text-white">{inr(m.total)}</span>
            </div>
          ))}
        </div>
      </div>
      {editing && <PaymentModal initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
