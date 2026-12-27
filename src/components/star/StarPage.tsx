'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Crown, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { FIRST_MONTH, MIN_DUE, WEIGHTS, brandShare, isMonth, monthBefore, monthEnd, monthTitle, type StarScore } from '@/lib/starOfMonth';
import { Face, useStar, type StarData } from '@/components/star/shared';

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const text = 'text-gray-900 dark:text-white', muted = 'text-xs text-gray-500 dark:text-violet-300/60';
const field = 'h-9 rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-900 dark:border-white/10 dark:bg-white/5 dark:text-white dark:[color-scheme:dark]';
const primary = 'rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const monthAfter = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)).toISOString().slice(0, 7);

const PARTS: { key: 'target' | 'onTime' | 'brandWins' | 'ownWins'; label: string; max: number }[] = [
  { key: 'target', label: 'Target', max: WEIGHTS.target }, { key: 'onTime', label: 'On time', max: WEIGHTS.onTime },
  { key: 'brandWins', label: 'Brand wins', max: WEIGHTS.brandWins }, { key: 'ownWins', label: 'Backbone wins', max: WEIGHTS.ownWins },
];

async function send(url: string, body: object) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'That did not work. Try again.');
}

function Parts({ s }: { s: StarScore }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
    {PARTS.map((p) => <div key={p.key}>
      <div className="flex items-baseline justify-between"><span className={muted}>{p.label}</span><span className={cn('text-sm font-semibold tabular-nums', text)}>{s.points[p.key]}<span className="font-normal text-gray-400"> / {p.max}</span></span></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"><div className="h-full rounded-full bg-brand dark:bg-violet-400" style={{ width: `${(s.points[p.key] / p.max) * 100}%` }} /></div>
    </div>)}
  </div>;
}

function Brands({ s }: { s: StarScore }) {
  if (!s.brands.length) return null;
  return <p className={muted}>{s.brands.map((b) => `${b.name}: ${b.share == null ? 'no plan entered' : `${Math.round(brandShare(b) * 100)}% of target`}`).join(' · ')}</p>;
}

function Review({ d, done }: { d: StarData; done: () => void }) {
  const list = d.scores ?? [], top = list.find((x) => x.rank === 1);
  const [pick, setPick] = useState(top?.id ?? ''), [reason, setReason] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  const w = list.find((x) => x.id === pick), other = !!w && w.rank !== 1, blocked = !w || (other && reason.trim().length < 10);
  const confirm = async () => {
    setBusy(true);
    try { await send('/api/star', { month: d.month, winnerId: pick, reason }); toast.success('Confirmed and announced'); done(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); setSure(false); }
  };
  return (
    <div className={cn(card, 'border-amber-300 dark:border-amber-400/40')}>
      <p className={cn('text-sm font-semibold', text)}>Confirm the Star for {monthTitle(d.month)}</p>
      <p className={muted}>Nobody outside top management sees this yet. Everyone is told once one of you confirms.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1"><span className={muted}>Star of the Month</span>
          <select value={pick} onChange={(e) => { setPick(e.target.value); setSure(false); }} className={field}><option value="">Pick a person</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.points.total}{x.qualified ? '' : ', not qualified'})</option>)}</select></label>
        <label className="flex min-w-[240px] flex-1 flex-col gap-1"><span className={muted}>{other ? 'Why this person, and not the top scorer (everyone reads this)' : 'Your words, if you want to add some (everyone reads this)'}</span>
          <input value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} className={field} /></label>
        {!sure && <button type="button" disabled={blocked} onClick={() => setSure(true)} className={primary}>Confirm</button>}
      </div>
      {w && <p className={cn('mt-2', muted)}>Reason shown: {w.why}.</p>}
      {sure && w && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
        <span className="flex-1">Announce {w.name} to everyone as the Star of {monthTitle(d.month)}? This cannot be changed afterwards.</span>
        <button type="button" onClick={() => setSure(false)} className="text-sm hover:underline">Cancel</button>
        <button type="button" disabled={busy} onClick={confirm} className={primary}>{busy ? 'Announcing…' : 'Announce'}</button>
      </div>}
    </div>
  );
}

function BackboneWins({ d, done }: { d: StarData; done: () => void }) {
  const last = monthEnd(d.month) < d.today ? monthEnd(d.month) : d.today;
  const [who, setWho] = useState(''), [date, setDate] = useState(last), [title, setTitle] = useState(''), [busy, setBusy] = useState(false);
  const run = async (body: object, after?: () => void) => { setBusy(true); try { await send('/api/star/wins', body); after?.(); done(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className={card}>
      <p className={cn('text-sm font-semibold', text)}>Wins for Backbone</p>
      <p className={muted}>A new client, extra business or a better way of working. Two or more give the full {WEIGHTS.ownWins} points. Brand wins come from each brand&apos;s approved wins.</p>
      {d.backboneWins.length > 0 && <ul className="mt-3 divide-y divide-gray-100 dark:divide-white/5">
        {d.backboneWins.map((w) => <li key={w.id} className={cn('flex items-center gap-3 py-2 text-sm', text)}><span className="min-w-0 flex-1">{w.title} <span className={muted}>· {w.personName} · {w.date} · added by {w.createdByName}</span></span>
          {!d.winner && <button type="button" disabled={busy} onClick={() => run({ remove: w.id })} aria-label={`Remove: ${w.title}`} className="p-1 text-gray-400 hover:text-red-600"><X className="size-4" /></button>}</li>)}
      </ul>}
      {!d.winner && <form onSubmit={(e) => { e.preventDefault(); void run({ personId: who, date, title }, () => setTitle('')); }} className="mt-3 flex flex-wrap items-end gap-2">
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" className={field}><option value="">Person</option>{(d.scores ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <input type="date" value={date} min={`${d.month}-01`} max={last} onChange={(e) => setDate(e.target.value)} aria-label="Day" className={field} />
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="What was the win?" aria-label="What was the win" className={cn(field, 'min-w-[200px] flex-1')} />
        <button type="submit" disabled={busy || !who || title.trim().length < 5} className={cn(primary, 'flex items-center gap-1')}><Plus className="size-4" /> Add</button>
      </form>}
    </div>
  );
}

function Board({ scores }: { scores: StarScore[] }) {
  return (
    <div className={cn(card, 'overflow-x-auto p-0')}>
      <table className="w-full min-w-[860px] text-sm">
        <thead><tr className="border-b border-gray-200 text-left dark:border-white/10">{['#', 'Person', 'Points', ...PARTS.map((p) => `${p.label} (${p.max})`), 'Overdue', 'Own dates moved'].map((h) => <th key={h} className={cn('px-3 py-2 font-medium', muted)}>{h}</th>)}</tr></thead>
        <tbody>{scores.map((s) => (
          <tr key={s.id} className={cn('border-b border-gray-100 align-top last:border-0 dark:border-white/5', s.rank === 1 && 'bg-amber-50/60 dark:bg-amber-400/5', !s.qualified && 'opacity-60')}>
            <td className={cn('px-3 py-2 font-semibold', text)}>{s.rank || '-'}</td>
            <td className="max-w-[380px] px-3 py-2"><div className="flex items-start gap-2"><Face p={s} /><div><p className={cn('font-medium', text)}>{s.name}{!s.qualified && <span className={muted}> · fewer than {MIN_DUE} tasks due</span>}</p><p className={muted}>{s.why}</p><Brands s={s} /></div></div></td>
            <td className={cn('px-3 py-2 text-base font-bold tabular-nums', text)}>{s.points.total}</td>
            {PARTS.map((p) => <td key={p.key} className={cn('px-3 py-2 tabular-nums', text)}>{s.points[p.key]}</td>)}
            <td className={cn('px-3 py-2 tabular-nums', s.overdue ? 'text-red-600 dark:text-red-400' : text)}>{s.overdue}</td>
            <td className={cn('px-3 py-2 tabular-nums', text)}>{s.datesMoved}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

/** Star of the Month: the leader dashboard, how the points work, and top management's review. */
export function StarPage() {
  const asked = useSearchParams().get('month') ?? '';
  const [month, setMonth] = useState(isMonth(asked) ? asked : '');
  const { data: d, isLoading, error } = useStar(month), qc = useQueryClient();
  const done = () => { void qc.invalidateQueries({ queryKey: ['star'] }); };
  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className={cn('flex items-center gap-2 text-xl font-semibold', text)}><Crown className="size-5 text-amber-500" /> Star of the Month</h1>
          <p className={muted}>One person each month, chosen on results and confirmed by top management.</p></div>
        {d && <div className="flex items-center gap-1">
          <button type="button" aria-label="Month before" disabled={d.month <= '2026-12'} onClick={() => setMonth(monthBefore(d.month))} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-white/10"><ChevronLeft className="size-4" /></button>
          <span className={cn('min-w-[130px] text-center text-sm font-medium', text)}>{monthTitle(d.month)}</span>
          <button type="button" aria-label="Month after" disabled={d.month >= d.today.slice(0, 7)} onClick={() => setMonth(monthAfter(d.month))} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-white/10"><ChevronRight className="size-4" /></button>
        </div>}
      </div>

      {isLoading && <div className="flex justify-center py-16"><Loader2 className="size-6 animate-spin text-violet-500" /></div>}
      {error && <div className={cn(card, 'text-sm text-red-600 dark:text-red-400')}>{(error as Error).message}</div>}
      {d && <>
        {d.trial && <div className={cn(card, 'text-sm', text)}>This is a trial month, so people can see how the points work. The first Star is for {monthTitle(FIRST_MONTH)}.</div>}
        {d.winner && <div className="flex flex-wrap items-center gap-4 rounded-xl bg-gradient-to-r from-[#1E1850] via-[#2B246D] to-[#4B3FB5] p-5 text-white">
          <Face p={d.winner} size="size-16" /><div className="min-w-[220px] flex-1"><p className="text-lg font-semibold">{d.winner.name}</p><p className="text-sm text-indigo-100/90">{d.winner.why}.</p>{d.winner.reason && <p className="mt-1 text-sm text-indigo-100/90">{d.winner.reason}</p>}<p className="mt-1 text-xs text-indigo-200">Confirmed by {d.winner.by}</p></div>
        </div>}
        {d.over && !d.winner && !d.judge && !d.trial && <div className={cn(card, 'text-sm', text)}>Top management is reviewing {monthTitle(d.month)}. The Star is announced once they confirm.</div>}
        {d.judge && d.over && !d.winner && !d.trial && <Review key={`${d.month}-${d.scores?.[0]?.id}`} d={d} done={done} />}

        {!d.judge && d.competes && d.me && <div className={cn(card, 'space-y-3')}>
          <div className="flex items-baseline justify-between"><p className={cn('text-sm font-semibold', text)}>Your points</p><p className={cn('text-2xl font-bold tabular-nums', text)}>{d.me.points.total}<span className="text-sm font-normal text-gray-400"> / 100</span></p></div>
          <Parts s={d.me} /><p className={muted}>{d.me.why}.{d.me.qualified ? '' : ` You need at least ${MIN_DUE} tasks due in the month to qualify.`}</p><Brands s={d.me} />
        </div>}
        {!d.judge && d.top.length > 0 && <div className={card}>
          <p className={cn('text-sm font-semibold', text)}>{d.over ? 'Top three' : 'Leading so far'}</p>
          <ul className="mt-2 divide-y divide-gray-100 dark:divide-white/5">{d.top.map((t) => <li key={t.id} className="flex items-center gap-3 py-2"><span className={cn('w-5 text-sm font-semibold', text)}>{t.rank}</span><Face p={t} /><span className={cn('flex-1 text-sm', text)}>{t.name}</span><span className={cn('font-semibold tabular-nums', text)}>{t.total}</span></li>)}</ul>
        </div>}
        {d.judge && d.scores && <Board scores={d.scores} />}
        {d.judge && <BackboneWins key={d.month} d={d} done={done} />}

        <div className={card}>
          <p className={cn('text-sm font-semibold', text)}>How the 100 points work</p>
          <ul className="mt-2 space-y-1.5 text-sm text-gray-700 dark:text-violet-100/80">
            <li><b>Target, {WEIGHTS.target}:</b> for KAMs, sales against the plan, each brand counting the same and no more than 100%. A brand with no plan entered counts 0. For everyone else, the share of their tasks due that got done.</li>
            <li><b>Tasks on time, {WEIGHTS.onTime}:</b> tasks finished by the due date, out of those finished and those left overdue.</li>
            <li><b>Wins, {WEIGHTS.brandWins + WEIGHTS.ownWins}:</b> {WEIGHTS.brandWins} for approved wins for brands (money saved, extra sales), {WEIGHTS.ownWins} for wins for Backbone.</li>
            <li><b>To qualify:</b> at least {MIN_DUE} tasks due in the month. On a tie, fewer overdue tasks wins.</li>
          </ul>
        </div>
        {d.past.length > 0 && <div className={card}><p className={cn('text-sm font-semibold', text)}>Past Stars</p>
          <ul className="mt-2 divide-y divide-gray-100 dark:divide-white/5">{d.past.map((p) => <li key={p.month} className="flex items-center gap-3 py-2"><Face p={p} /><div><p className={cn('text-sm font-medium', text)}>{p.name} · {monthTitle(p.month)}</p><p className={muted}>{p.why}</p></div></li>)}</ul></div>}
      </>}
    </div>
  );
}
