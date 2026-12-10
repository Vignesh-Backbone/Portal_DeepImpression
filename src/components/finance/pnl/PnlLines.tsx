'use client';

import { useState } from 'react';
import { Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN, BTN_GHOST, Field, INPUT, Modal, inr } from '@/components/finance/ui';
import { lakh, monthName, usePnlAction, type PnlData, type PnlLineRow } from './usePnl';

/** One side of the P&L (clients or costs): a row per line, a column per month. Actual on top, plan under it (click to change). */
export function PnlLines({ data, kind, coverage = {}, editable = true }: { data: PnlData; kind: 'INCOME' | 'EXPENSE'; coverage?: Record<string, [number, number]>; editable?: boolean }) {
  const partial = (k: string) => !!coverage[k] && coverage[k][0] > 0 && coverage[k][0] < coverage[k][1];
  const lines = data.lines.filter((l) => l.kind === kind);
  const sections = [...new Set(lines.map((l) => l.section))];
  const [edit, setEdit] = useState<PnlLineRow | 'new' | null>(null);
  const [hideEmpty, setHideEmpty] = useState(true);
  const shown = hideEmpty ? lines.filter((l) => l.planTotal || l.actualTotal) : lines;
  const covered = new Set(data.monthly.filter((m) => (kind === 'INCOME' ? m.incomeActual : m.expenseActual) != null).map((m) => m.month));
  const good = (plan: number, actual: number) => (kind === 'INCOME' ? actual >= plan : actual <= plan);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-violet-200/70">
          <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} className="rounded border-gray-300 text-brand focus:ring-brand" />
          Hide lines with no plan and no actual ({lines.length - lines.filter((l) => l.planTotal || l.actualTotal).length})
        </label>
        <button className={BTN_GHOST} onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> Add {kind === 'INCOME' ? 'client' : 'cost'}</button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3">
        <table className="w-full min-w-[1100px] text-xs">
          <thead className="bg-gray-50 text-left uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
            <tr>
              <th className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 dark:bg-surface-dark-3">{kind === 'INCOME' ? 'Client' : 'Cost'}</th>
              {data.months.map((m) => <th key={m} className="px-2 py-2.5 text-right">{monthName(m)}{partial(m) && <span className="block text-[10px] font-normal normal-case text-amber-700">{coverage[m][0]} of {coverage[m][1]} months in</span>}</th>)}
              {data.months.length > 1 && <th className="px-3 py-2.5 text-right">Year</th>}
            </tr>
          </thead>
          <tbody>
            {sections.map((sec) => {
              const rows = shown.filter((l) => l.section === sec);
              if (!rows.length) return null;
              const all = lines.filter((l) => l.section === sec);
              return [
                <tr key={`h${sec}`} className="border-t border-gray-100 bg-violet-50/50 dark:border-violet-900/30 dark:bg-violet-500/5">
                  <td className="sticky left-0 z-10 bg-violet-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-brand dark:bg-surface-dark-3 dark:text-violet-200">{sec}</td>
                  {data.months.map((m) => {
                    const p = all.reduce((n, l) => n + (l.plan[m] ?? 0), 0), a = all.reduce((n, l) => n + (l.actual[m] ?? 0), 0);
                    return <td key={m} className="px-2 py-2 text-right tabular-nums"><span className="font-semibold text-gray-900 dark:text-white">{covered.has(m) ? lakh(a) : '—'}</span><br /><span className="text-gray-400">{lakh(p)}</span></td>;
                  })}
                  {data.months.length > 1 && <td className="px-3 py-2 text-right font-semibold tabular-nums text-gray-900 dark:text-white">{lakh(all.reduce((n, l) => n + l.actualTotal, 0))}<br /><span className="font-normal text-gray-400">{lakh(all.reduce((n, l) => n + l.planTotal, 0))}</span></td>}
                </tr>,
                ...rows.map((l) => (
                  <tr key={l.id} className="group border-t border-gray-100 hover:bg-gray-50/60 dark:border-violet-900/30 dark:hover:bg-white/[0.02]">
                    <td className="sticky left-0 z-10 max-w-[13rem] bg-white px-3 py-2 group-hover:bg-gray-50 dark:bg-surface-dark-3">
                      <button className="flex items-center gap-1.5 text-left text-sm font-medium text-gray-900 hover:text-brand dark:text-white" onClick={() => setEdit(l)}>
                        <span className="truncate">{l.name}</span><Pencil className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-60" />
                      </button>
                      <p className="truncate text-[11px] text-gray-400">{[l.kam, l.aliases.length ? `${l.aliases.length} Tally name${l.aliases.length > 1 ? 's' : ''}` : 'No Tally name yet'].filter(Boolean).join(' · ')}</p>
                    </td>
                    {data.months.map((m) => <PlanCell key={m} line={l} month={m} covered={covered.has(m)} good={good} editable={editable} judged={!partial(m)} />)}
                    {data.months.length > 1 && <td className="px-3 py-2 text-right tabular-nums">
                      <span className="font-medium text-gray-900 dark:text-white">{lakh(l.actualTotal)}</span><br /><span className="text-gray-400">{lakh(l.planTotal)}</span>
                    </td>}
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-400">Top number: actual, before GST, from the workbook for months before Tally takes over, then from Tally ({kind === 'INCOME' ? 'Sales less Credit Notes' : 'bills, journals and direct payments'}). Under it: the plan. Click a plan figure to change it. Months with no Tally upload show —.</p>

      {edit && <LineModal data={data} kind={kind} line={edit === 'new' ? null : edit} sections={sections} onClose={() => setEdit(null)} />}
    </div>
  );
}

function PlanCell({ line, month, covered, good, editable = true, judged = true }: { line: PnlLineRow; month: string; covered: boolean; good: (p: number, a: number) => boolean; editable?: boolean; judged?: boolean }) {
  const act = usePnlAction();
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  const p = line.plan[month] ?? 0, a = line.actual[month] ?? 0;
  const save = () => {
    setEditing(false);
    const n = val.trim() === '' ? 0 : Number(val.replace(/[,₹\s]/g, ''));
    if (!Number.isFinite(n) || n === p) return;
    act.mutate({ url: `/api/finance/pnl/lines/${line.id}`, method: 'PATCH', body: { plan: { [month]: n } } });
  };
  return (
    <td className="px-2 py-2 text-right tabular-nums">
      <span className={cn('font-medium', !covered ? 'text-gray-300 dark:text-violet-300/30' : !p && !a ? 'text-gray-300' : !judged ? 'text-gray-900 dark:text-white' : good(p, a) ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>{covered ? lakh(a) : '—'}</span><br />
      {!editable ? <span className="text-gray-400" title={`Plan ${inr(p)} · switch to Month to change it`}>{lakh(p)}</span> : editing ? (
        <input autoFocus className="w-20 rounded border border-brand px-1 py-0.5 text-right text-xs dark:bg-surface-dark-2 dark:text-white" value={val}
          onChange={(e) => setVal(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }} />
      ) : (
        <button className="rounded px-0.5 text-gray-400 hover:bg-violet-50 hover:text-brand dark:hover:bg-white/5" title={`Plan ${inr(p)} · click to change`} onClick={() => { setVal(p ? String(p) : ''); setEditing(true); }}>
          {act.isPending ? <Loader2 className="inline h-3 w-3 animate-spin" /> : p ? lakh(p) : '+'}
        </button>
      )}
    </td>
  );
}

function LineModal({ data, kind, line, sections, onClose }: { data: PnlData; kind: 'INCOME' | 'EXPENSE'; line: PnlLineRow | null; sections: string[]; onClose: () => void }) {
  const act = usePnlAction();
  const [f, setF] = useState({
    name: line?.name ?? '', section: line?.section ?? sections[0] ?? '', kam: line?.kam ?? '',
    gst: String(Math.round((line?.gstRate ?? 0.18) * 100)), tds: String(Math.round((line?.tdsRate ?? (kind === 'INCOME' ? 0.1 : 0)) * 100)),
  });
  const [aliases, setAliases] = useState<string[]>(line?.aliases ?? []);
  const [alias, setAlias] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const save = () => {
    const body = { name: f.name, section: f.section, kam: f.kam || null, gstRate: Number(f.gst || 0) / 100, tdsRate: Number(f.tds || 0) / 100 };
    if (line) act.mutate({ url: `/api/finance/pnl/lines/${line.id}`, method: 'PATCH', body: { ...body, aliases }, ok: 'Saved' }, { onSuccess: onClose });
    else act.mutate({ url: '/api/finance/pnl/lines', body: { ...body, fy: data.fy, kind }, ok: 'Added' }, { onSuccess: onClose });
  };
  const remove = () => {
    if (!line || !window.confirm(`Remove "${line.name}" and its plan figures from FY ${data.fyLabel}? Its Tally ledgers will show as not matched again. This cannot be undone.`)) return;
    act.mutate({ url: `/api/finance/pnl/lines/${line.id}`, method: 'DELETE', ok: 'Removed' }, { onSuccess: onClose });
  };

  return (
    <Modal title={line ? line.name : kind === 'INCOME' ? 'Add a client' : 'Add a cost'} onClose={onClose}
      footer={<>
        {line && <button className={cn(BTN_GHOST, 'mr-auto text-red-600')} onClick={remove} disabled={act.isPending}><Trash2 className="h-4 w-4" /> Remove</button>}
        <button className={BTN_GHOST} onClick={onClose}>Cancel</button>
        <button className={BTN} onClick={save} disabled={act.isPending || !f.name.trim() || !f.section.trim()}>{act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save</button>
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input className={INPUT} value={f.name} onChange={set('name')} /></Field>
        <Field label="Section">
          <input className={INPUT} list="pnl-sections" value={f.section} onChange={set('section')} />
          <datalist id="pnl-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        {kind === 'INCOME' && <Field label="KAM"><input className={INPUT} value={f.kam} onChange={set('kam')} /></Field>}
        <Field label="GST %"><input className={INPUT} inputMode="decimal" value={f.gst} onChange={set('gst')} /></Field>
        <Field label="TDS %"><input className={INPUT} inputMode="decimal" value={f.tds} onChange={set('tds')} /></Field>
      </div>
      {line && (
        <div className="mt-5">
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Tally ledger names</p>
          <p className="mb-2 text-xs text-gray-400">Vouchers for these ledgers count towards this line. The line&apos;s own name always counts.</p>
          <div className="flex flex-wrap gap-1.5">
            {aliases.map((a) => (
              <span key={a} className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-1 text-xs text-brand dark:bg-violet-500/10 dark:text-violet-200">
                {a}<button onClick={() => setAliases(aliases.filter((x) => x !== a))} aria-label={`Remove ${a}`}><X className="h-3 w-3" /></button>
              </span>
            ))}
            {!aliases.length && <span className="text-xs text-gray-400">None yet. Match them from the &quot;Not matched&quot; list, or type one below.</span>}
          </div>
          <div className="mt-2 flex gap-2">
            <input className={INPUT} placeholder="Ledger name exactly as in Tally" value={alias} onChange={(e) => setAlias(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && alias.trim()) { setAliases([...new Set([...aliases, alias.trim()])]); setAlias(''); } }} />
            <button className={BTN_GHOST} disabled={!alias.trim()} onClick={() => { setAliases([...new Set([...aliases, alias.trim()])]); setAlias(''); }}>Add</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
