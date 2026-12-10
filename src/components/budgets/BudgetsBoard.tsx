'use client';

/**
 * Monthly ad budgets per brand and platform. Anju is reminded on the 1st to fill this in; KAMs can set their own
 * brands. Paste a list ("Swiggy - 3.5 Lakhs" per line, or two columns from Excel), copy last month, or type rows.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { BUDGET_PLATFORMS, currencyFor, istMonth, parsePasted, type BudgetRow } from '@/lib/budgets/adBudgets';

interface Brand { id: string; name: string; kam: string | null; rows: BudgetRow[]; prev: BudgetRow[]; setBy: string | null; setAt: string | null }
interface Data { month: string; label: string; prev: string; prevLabel: string; clients: Brand[] }

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const muted = 'text-xs text-gray-500 dark:text-gray-400';
const field = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 placeholder:text-gray-400 dark:border-white/15 dark:bg-surface-dark-3 dark:text-white dark:placeholder:text-gray-500';
const btn = 'rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/15 dark:text-gray-100 dark:hover:bg-white/5';
const primary = 'rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50';
const money = (n: number, c: string) => `${c === 'INR' ? '₹' : c + ' '}${n.toLocaleString(c === 'INR' ? 'en-IN' : 'en-GB', { maximumFractionDigits: 0 })}`;
const total = (rows: BudgetRow[]) => Object.entries(rows.reduce<Record<string, number>>((a, r) => ({ ...a, [r.currency]: (a[r.currency] ?? 0) + r.amount }), {})).map(([c, n]) => money(n, c)).join(' + ') || '—';

function Editor({ b, month, onDone }: { b: Brand; month: string; onDone: () => void }) {
  const [rows, setRows] = useState<BudgetRow[]>(b.rows.length ? b.rows : []);
  const [paste, setPaste] = useState(''), [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<BudgetRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const read = () => {
    const { rows: got, skipped } = parsePasted(paste);
    if (!got.length) { toast.error('Could not read any lines. Use one platform and amount per line, e.g. "Blinkit - 7 lakhs".'); return; }
    setRows((cur) => { const next = [...cur]; for (const g of got) { const i = next.findIndex((x) => x.platform === g.platform); if (i >= 0) next[i] = g; else next.push(g); } return next; });
    setPaste('');
    toast.success(`Read ${got.length} platform${got.length > 1 ? 's' : ''}${skipped.length ? `; could not read: ${skipped.join(' | ')}` : ''}`);
  };
  const save = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/budgets', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: b.id, month, rows }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not save.');
      toast.success(`Budgets saved for ${b.name}`); onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-gray-100 pt-3 dark:border-white/10">
      <div className="flex flex-col gap-2">
        <textarea className={field} rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Paste budgets" placeholder={'Paste budgets, one platform per line:\nSwiggy - 3.5 Lakhs\nBlinkit - 7 lakhs'} />
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={read} disabled={!paste.trim()}>Read pasted lines</button>
          {b.prev.length ? <button className={btn} onClick={() => setRows(b.prev.map((r) => ({ ...r })))}>Copy last month</button> : null}
          <button className={btn} onClick={() => setRows((r) => [...r, { platform: BUDGET_PLATFORMS.find((p) => !r.some((x) => x.platform === p)) ?? 'Other', amount: 0, currency: 'INR' }])}>Add a platform</button>
        </div>
      </div>
      {rows.length ? (
        <table className="w-full text-sm">
          <thead><tr className={cn(muted, 'text-left')}><th className="py-1 font-medium">Platform</th><th className="py-1 font-medium">Budget for the month</th><th className="py-1 font-medium">Currency</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="py-1 pr-2"><select className={cn(field, 'w-full')} value={r.platform} onChange={(e) => set(i, { platform: e.target.value, currency: currencyFor(e.target.value) })} aria-label="Platform">{[...new Set([r.platform, ...BUDGET_PLATFORMS])].map((p) => <option key={p}>{p}</option>)}</select></td>
                <td className="py-1 pr-2"><input className={cn(field, 'w-full')} type="number" min={0} value={r.amount} onChange={(e) => set(i, { amount: Number(e.target.value) || 0 })} aria-label={`${r.platform} budget`} /></td>
                <td className="py-1 pr-2"><select className={field} value={r.currency} onChange={(e) => set(i, { currency: e.target.value })} aria-label="Currency">{['INR', 'AED', 'SAR', 'USD'].map((c) => <option key={c}>{c}</option>)}</select></td>
                <td className="py-1"><button className={btn} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${r.platform}`}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className={muted}>No platforms yet. Paste the budgets, copy last month or add a platform.</p>}
      <div className="flex items-center gap-3"><button className={primary} onClick={save} disabled={busy}>Save budgets</button><span className={muted}>Total {total(rows)}</span></div>
    </div>
  );
}

export function BudgetsBoard({ initialMonth, clientId }: { initialMonth?: string | null; clientId?: string }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(initialMonth && /^\d{4}-\d{2}$/.test(initialMonth) ? initialMonth : istMonth());
  const [open, setOpen] = useState<string | null>(clientId ?? null), [q, setQ] = useState('');
  const { data, isLoading, error } = useQuery({
    queryKey: ['budgets', month, clientId ?? 'all'],
    queryFn: async (): Promise<Data> => { const r = await fetch(`/api/budgets?month=${month}${clientId ? `&clientId=${clientId}` : ''}`), j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not load budgets.'); return j.data; },
  });
  const brands = useMemo(() => (data?.clients ?? []).filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const set = (data?.clients ?? []).filter((c) => c.rows.length).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className={field} type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        {!clientId ? <input className={cn(field, 'min-w-56')} placeholder="Search brands" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search brands" /> : null}
        {data && !clientId ? <span className={muted}>{set} of {data.clients.length} brands have budgets for {data.label}</span> : null}
      </div>
      {error ? <div className={cn(card, 'text-sm text-red-700 dark:text-red-300')}>{(error as Error).message}</div> : null}
      {isLoading ? <div className={cn(card, muted)}>Loading budgets…</div> : null}
      {data && !brands.length ? <div className={cn(card, 'text-sm text-gray-700 dark:text-gray-100')}>No brands to show. Budgets can be set by admins, Anju, Arun and each brand&apos;s KAM.</div> : null}
      {brands.map((b) => (
        <div key={b.id} className={card}>
          <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === b.id ? null : b.id)} aria-expanded={open === b.id}>
            <span className="text-sm font-semibold text-gray-900 dark:text-white">{b.name}</span>
            {b.kam ? <span className={muted}>KAM {b.kam}</span> : null}
            <span className={cn('ml-auto rounded-full px-2 py-0.5 text-xs font-medium', b.rows.length ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300')}>{b.rows.length ? `Set · ${total(b.rows)}` : 'Not set'}</span>
          </button>
          {b.rows.length && open !== b.id ? <p className={cn(muted, 'mt-1')}>{b.rows.map((r) => `${r.platform} ${money(r.amount, r.currency)}`).join(' · ')}{b.setBy ? ` — by ${b.setBy}` : ''}</p> : null}
          {open === b.id && data ? <Editor key={`${b.id}-${month}`} b={b} month={data.month} onDone={() => qc.invalidateQueries({ queryKey: ['budgets'] })} /> : null}
        </div>
      ))}
    </div>
  );
}
