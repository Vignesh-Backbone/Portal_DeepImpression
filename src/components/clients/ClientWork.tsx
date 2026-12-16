'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, ExternalLink, Loader2, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD } from '@/components/clients/ClientTimeline';
import { useReviewWork, useSaveWork, useWorkLog, type UnloggedTask, type WorkLog, type WorkRow } from '@/hooks/useClientProfile';
import { CURRENCIES, JOBS, KINDS, TEAMS, dayName, hours, money, monthName, summarise, type Kind, type Team } from '@/lib/clientWork';

const LABEL = 'block text-xs font-medium text-gray-500 dark:text-violet-300/60 uppercase tracking-wider mb-1';
const CARD = 'bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40';
const KIND_CHIP: Record<string, string> = {
  MONEY_SAVED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400', EXTRA_SALES: 'bg-brand/10 text-brand',
  ADS_IMPROVED: 'bg-amber-500/10 text-amber-700 dark:text-amber-400', KEPT_RUNNING: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
};
const STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Waiting for approval', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  APPROVED: { label: 'Shown to the brand', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  REJECTED: { label: 'Sent back', cls: 'bg-red-500/10 text-red-700 dark:text-red-400' },
};
const today = () => new Date().toISOString().slice(0, 10);

function WorkForm({ clientId, log, initial, task, onClose }: { clientId: string; log: WorkLog; initial?: WorkRow; task?: UnloggedTask; onClose: () => void }) {
  const save = useSaveWork(clientId, initial?.id);
  const [team, setTeam] = useState<Team>((initial?.team as Team) ?? task?.team ?? log.me.team);
  const [job, setJob] = useState(initial?.job ?? '');
  const [title, setTitle] = useState(initial?.title ?? task?.title ?? '');
  const [date, setDate] = useState(initial?.date ?? task?.date ?? today());
  const [count, setCount] = useState(String(initial?.count ?? 1));
  const [mins, setMins] = useState(initial?.minutes != null ? String(initial.minutes) : task?.minutes != null ? String(task.minutes) : '');
  const [kind, setKind] = useState<Kind>((initial?.kind as Kind) ?? 'KEPT_RUNNING');
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '');
  const [currency, setCurrency] = useState(initial?.currency ?? log.entries[0]?.currency ?? 'INR');
  const [how, setHow] = useState(initial?.how ?? '');
  const [proof, setProof] = useState(initial?.proofUrl ?? '');
  const jobs = JOBS[team], theJob = jobs.includes(job) ? job : jobs[0];
  const n = Number(count), a = amount.trim() === '' ? null : Number(amount.replace(/,/g, '')), m = mins.trim() === '' ? null : Number(mins);
  const valued = kind !== 'KEPT_RUNNING';
  const ok = title.trim().length >= 5 && Number.isInteger(n) && n >= 1 && (a === null || (Number.isFinite(a) && a >= 0)) && (m === null || (Number.isInteger(m) && m >= 1)) && (!valued || !a || how.trim().length >= 5);
  const submit = () => save.mutate({
    date, title: title.trim(), team, job: theJob, count: n, minutes: m, kind, amount: valued ? a : null, currency, how: how.trim() || null, proofUrl: proof.trim() || null,
    ...(initial ? {} : { taskId: task?.id ?? null, doneById: task?.doneById ?? undefined }),
  }, { onSuccess: onClose });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) submit(); }} className="rounded-xl border border-brand/30 bg-brand/5 p-4 grid grid-cols-1 sm:grid-cols-6 gap-3">
      {task && <p className="sm:col-span-6 text-xs text-gray-600 dark:text-violet-200/70">From task <span className="font-mono">{task.humanId}</span>{task.doneByName ? `, done by ${task.doneByName}` : ''}. Rewrite the title so the brand understands it.</p>}
      <div className="sm:col-span-4"><label className={LABEL}>What we did (the brand reads this)</label><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Fixed 9 listings that were hidden from search" className={FIELD} /></div>
      <div className="sm:col-span-2"><label className={LABEL}>Day</label><input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className={FIELD} /></div>
      <div className="sm:col-span-2"><label className={LABEL}>Team</label><select value={team} onChange={(e) => setTeam(e.target.value as Team)} className={FIELD}>{(Object.keys(TEAMS) as Team[]).map((t) => <option key={t} value={t}>{TEAMS[t]}</option>)}</select></div>
      <div className="sm:col-span-2"><label className={LABEL}>Kind of job</label><select value={theJob} onChange={(e) => setJob(e.target.value)} className={FIELD}>{jobs.map((j) => <option key={j}>{j}</option>)}</select></div>
      <div><label className={LABEL}>How many</label><input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} className={FIELD} /></div>
      <div><label className={LABEL}>Minutes spent</label><input type="number" min={1} value={mins} onChange={(e) => setMins(e.target.value)} placeholder="optional" className={FIELD} /></div>
      <div className="sm:col-span-2"><label className={LABEL}>Result for the brand</label><select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={FIELD}>{(Object.keys(KINDS) as Kind[]).map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></div>
      {valued && <>
        <div className="sm:col-span-2"><label className={LABEL}>Amount</label><div className="flex gap-2"><select value={currency} onChange={(e) => setCurrency(e.target.value)} className={cn(FIELD, 'w-24')} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="leave empty if not measured" className={FIELD} /></div></div>
        <div className="sm:col-span-2"><label className={LABEL}>How the amount was worked out</label><input value={how} onChange={(e) => setHow(e.target.value)} maxLength={300} placeholder="Amount credited by Amazon" className={FIELD} /></div>
      </>}
      <div className="sm:col-span-6"><label className={LABEL}>Proof link (case, report, file in Drive)</label><input value={proof} onChange={(e) => setProof(e.target.value)} maxLength={600} placeholder="https://…" className={FIELD} /></div>
      <p className="sm:col-span-6 text-xs text-gray-500 dark:text-violet-300/60">{log.canApprove ? 'You approve entries for this client, so this one shows to the brand as soon as it is saved.' : 'The brand sees this once the account lead approves it.'} Only enter an amount you can show proof for.</p>
      <div className="sm:col-span-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white">Cancel</button>
        <button type="submit" disabled={!ok || save.isPending} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">{save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save</button>
      </div>
    </form>
  );
}

function Row({ clientId, e, log, onEdit }: { clientId: string; e: WorkRow; log: WorkLog; onEdit: () => void }) {
  const review = useReviewWork(clientId);
  const canChange = log.canApprove || (e.createdById === log.me.id && e.status !== 'APPROVED');
  const st = STATUS[e.status];
  return (
    <li className="py-3 flex flex-wrap items-start gap-x-4 gap-y-2">
      <span className="w-14 shrink-0 text-xs text-gray-500 dark:text-violet-300/60 pt-0.5">{dayName(e.date)}</span>
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm text-gray-900 dark:text-white">{e.title}{e.count > 1 && <span className="text-gray-500 dark:text-violet-300/60"> · {e.count}</span>}</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/60">{TEAMS[e.team as Team] ?? e.team} · {e.job} · {e.doneByName}{e.minutes ? ` · ${hours(e.minutes)}` : ''}
          {e.proofUrl && <> · <a href={e.proofUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-brand hover:underline">proof <ExternalLink className="w-3 h-3" /></a></>}</p>
        {e.how && <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/60">Worked out as: {e.how}</p>}
        {e.sourceNote && <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/60">{e.sourceNote} <span className="text-gray-400 dark:text-violet-300/45">(only the team sees this line)</span></p>}
        {e.status === 'REJECTED' && e.reviewNote && <p className="mt-1 text-xs text-red-700 dark:text-red-400">{e.reviewedByName ?? 'The account lead'} asked: {e.reviewNote}</p>}
      </div>
      <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', KIND_CHIP[e.kind])}>{KINDS[e.kind as Kind] ?? e.kind}</span>
      <span className="w-28 text-right text-sm tabular-nums text-gray-900 dark:text-white">{e.amount ? money(e.amount, e.currency) : '—'}</span>
      <span className={cn('px-2 py-0.5 rounded-full text-xs font-medium', st.cls)}>{st.label}</span>
      <span className="flex items-center gap-1">
        {log.canApprove && e.status !== 'APPROVED' && <button type="button" disabled={review.isPending} onClick={() => review.mutate({ entryId: e.id, action: 'approve' })} className="p-1.5 text-emerald-600 hover:bg-emerald-500/10 rounded" aria-label={`Approve: ${e.title}`} title="Approve: show to the brand"><Check className="w-4 h-4" /></button>}
        {log.canApprove && e.status === 'PENDING' && <button type="button" disabled={review.isPending} onClick={() => { const note = window.prompt('What needs to change?'); if (note && note.trim().length >= 3) review.mutate({ entryId: e.id, action: 'reject', note }); }} className="p-1.5 text-amber-600 hover:bg-amber-500/10 rounded" aria-label={`Send back: ${e.title}`} title="Send back"><X className="w-4 h-4" /></button>}
        {canChange && <button type="button" onClick={onEdit} className="p-1.5 text-gray-400 hover:text-gray-800 dark:hover:text-white" aria-label={`Edit: ${e.title}`}><Pencil className="w-4 h-4" /></button>}
        {canChange && <button type="button" disabled={review.isPending} onClick={() => { if (window.confirm(`Remove "${e.title}" from the record? The brand will no longer see it.`)) review.mutate({ entryId: e.id, action: 'remove' }); }} className="p-1.5 text-gray-400 hover:text-status-absent" aria-label={`Remove: ${e.title}`}><Trash2 className="w-4 h-4" /></button>}
      </span>
    </li>
  );
}

/** What Backbone did for this client and what it was worth: the team logs it, the account lead approves, the brand sees it. */
export function ClientWork({ clientId }: { clientId: string }) {
  const { data: log, isLoading, isError, refetch } = useWorkLog(clientId);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [fromTask, setFromTask] = useState<UnloggedTask | null>(null);
  if (isLoading) return <div className={cn(CARD, 'p-6 text-sm text-gray-500')}><Loader2 className="inline w-4 h-4 animate-spin mr-2" />Loading…</div>;
  if (isError || !log) return <div className={cn(CARD, 'p-6 text-sm text-gray-600 dark:text-violet-200/70')}>Could not load the record. <button type="button" onClick={() => refetch()} className="text-brand underline">Try again</button></div>;
  const shown = summarise(log.entries.filter((e) => e.status === 'APPROVED')), waiting = log.entries.filter((e) => e.status === 'PENDING').length;
  const months = summarise(log.entries).months;
  const close = () => { setEditing(null); setFromTask(null); };
  const tiles = [
    { label: 'Money saved', value: money(shown.saved, shown.currency) }, { label: 'Extra sales', value: money(shown.sales, shown.currency) },
    { label: 'Work done', value: `${shown.jobs} jobs`, sub: shown.minutes ? hours(shown.minutes) : undefined }, { label: 'Waiting for approval', value: String(waiting) },
  ];
  return (
    <div className="space-y-4">
      <div className={cn(CARD, 'p-6')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Work for the brand, and what it was worth</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-violet-200/70">The brand sees approved entries on its own page. <Link href={`/client/work?as=${clientId}`} target="_blank" className="text-brand hover:underline">See what the brand sees</Link> (admins).</p>
          </div>
          {editing === null && <button type="button" onClick={() => setEditing('new')} className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover"><Plus className="w-4 h-4" /> Log work</button>}
        </div>
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {tiles.map((t) => <div key={t.label} className="rounded-lg border border-gray-200 dark:border-violet-900/40 p-3"><p className="text-[11px] uppercase tracking-wider text-gray-500 dark:text-violet-300/60">{t.label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-gray-900 dark:text-white">{t.value}</p>{t.sub && <p className="text-xs text-gray-500">{t.sub}</p>}</div>)}
        </div>
        {editing === 'new' && <div className="mt-4"><WorkForm clientId={clientId} log={log} task={fromTask ?? undefined} onClose={close} /></div>}
      </div>

      {log.unlogged.length > 0 && editing === null && (
        <div className={cn(CARD, 'p-6')}>
          <p className="text-xs font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider">Finished tasks not in the record yet</p>
          <ul className="mt-2 divide-y divide-gray-100 dark:divide-white/5">
            {log.unlogged.map((t) => <li key={t.id} className="py-2 flex items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate text-gray-800 dark:text-gray-100/85"><span className="font-mono text-xs text-gray-400 mr-1.5">{t.humanId}</span>{t.title}<span className="text-gray-500"> · {t.doneByName ?? 'nobody assigned'} · {dayName(t.date)}</span></span>
              <button type="button" onClick={() => { setFromTask(t); setEditing('new'); }} className="shrink-0 text-brand hover:underline">Log it</button></li>)}
          </ul>
        </div>
      )}

      <div className={cn(CARD, 'p-6')}>
        {months.length === 0 ? <p className="text-sm text-gray-600 dark:text-violet-200/70">Nothing logged yet. Log each piece of work as it is finished, so the brand can see what was done and what it was worth.</p>
          : months.map((m) => (
            <div key={m.month} className="mb-4 last:mb-0">
              <p className="text-sm font-semibold text-brand">{monthName(m.month)}</p>
              <ul className="divide-y divide-gray-100 dark:divide-white/5">
                {m.entries.map((x) => { const e = x as WorkRow; return editing === e.id ? <li key={e.id} className="py-3"><WorkForm clientId={clientId} log={log} initial={e} onClose={close} /></li> : <Row key={e.id} clientId={clientId} e={e} log={log} onEdit={() => setEditing(e.id)} />; })}
              </ul>
            </div>
          ))}
      </div>
    </div>
  );
}
