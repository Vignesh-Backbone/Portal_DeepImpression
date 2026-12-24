'use client';

import { useMemo, useState } from 'react';
import { Loader2, Search, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ruleTextFor } from '@/lib/finance/books/categories';
import { BTN, BTN_GHOST, Field, INPUT, Modal, inr } from '@/components/finance/ui';
import { bankKey } from '@/lib/finance/books/keys';
import { AskButton, useQuestions } from './Ask';
import { CARD, HEAD, NUM, SELECT, TD, TH, dayName, dayShort, monthName, useBooksAction, type BooksData, type BooksLine } from './useBooks';

export interface BankFilter { month: string; cat: string; dir: string; q: string }

function Recategorise({ line, data, onClose }: { line: BooksLine; data: BooksData; onClose: () => void }) {
  const act = useBooksAction();
  const [category, setCategory] = useState(line.category);
  const [match, setMatch] = useState(() => ruleTextFor(line.narration));
  const needle = match.replace(/\s+/g, ' ').trim().toUpperCase();
  const hits = needle.length >= 3 ? data.lines.filter((l) => l.narration.toUpperCase().includes(needle)).length : 0;

  return (
    <Modal title="Change category" onClose={onClose} footer={<>
      <button className={BTN_GHOST} onClick={onClose}>Cancel</button>
      <button className={BTN} disabled={act.isPending || needle.length < 3} onClick={() => act.mutate({ url: '/api/finance/books/rules', body: { match: needle, category }, ok: `${hits} line${hits === 1 ? '' : 's'} now under ${category}` }, { onSuccess: onClose })}>
        {act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save
      </button>
    </>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-white/5">
          <p className="font-medium text-gray-900 dark:text-white">{line.party} · {line.withdrawal ? `${inr(line.withdrawal)} out` : `${inr(line.deposit)} in`}</p>
          <p className="mt-0.5 break-all text-xs text-gray-500 dark:text-violet-300/55">{line.narration}</p>
        </div>
        <Field label="Category">
          <select className={cn(SELECT, 'w-full')} value={category} onChange={(e) => setCategory(e.target.value)}>
            {data.categories.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="For every line whose narration contains" hint={needle.length < 3 ? 'Give at least 3 letters.' : `${hits} line${hits === 1 ? '' : 's'} this year match. New statements follow the same rule.`}>
          <input className={INPUT} value={match} onChange={(e) => setMatch(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export function BankTab({ data, filter, setFilter, go }: { data: BooksData; filter: BankFilter; setFilter: (f: Partial<BankFilter>) => void; go?: (t: 'questions', q?: Record<string, string>) => void }) {
  const act = useBooksAction();
  const questions = useQuestions().data?.queries ?? [];
  const [editing, setEditing] = useState<BooksLine | null>(null);
  const [shown, setShown] = useState(200);
  const [showRules, setShowRules] = useState(false);

  const months = useMemo(() => [...new Set(data.lines.map((l) => l.date.slice(0, 7)))].sort(), [data.lines]);
  const cats = useMemo(() => [...new Set(data.lines.map((l) => l.category))].sort(), [data.lines]);
  const rows = useMemo(() => {
    const q = filter.q.trim().toLowerCase();
    return data.lines.filter((l) =>
      (!filter.month || l.date.startsWith(filter.month)) && (!filter.cat || l.category === filter.cat) &&
      (filter.dir === 'in' ? l.deposit > 0 : filter.dir === 'out' ? l.withdrawal > 0 : true) &&
      (!q || l.narration.toLowerCase().includes(q) || l.party.toLowerCase().includes(q) || (l.ref ?? '').toLowerCase().includes(q)));
  }, [data.lines, filter]);
  const sumIn = rows.reduce((n, l) => n + l.deposit, 0), sumOut = rows.reduce((n, l) => n + l.withdrawal, 0);
  const many = data.accounts.length > 1;

  if (!data.lines.length) return <p className={cn(CARD, 'py-12 text-center text-sm text-gray-500')}>No bank statement covers FY {data.fyLabel} yet. Upload one under Uploads.</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={SELECT} value={filter.month} onChange={(e) => setFilter({ month: e.target.value })} aria-label="Month">
          <option value="">All months</option>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
        <select className={SELECT} value={filter.cat} onChange={(e) => setFilter({ cat: e.target.value })} aria-label="Category">
          <option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select className={SELECT} value={filter.dir} onChange={(e) => setFilter({ dir: e.target.value })} aria-label="In or out">
          <option value="">In and out</option><option value="in">Money in</option><option value="out">Money out</option>
        </select>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input className={cn(INPUT, 'pl-9')} placeholder="Search a name, narration or reference" value={filter.q} onChange={(e) => setFilter({ q: e.target.value })} />
        </div>
        {(filter.month || filter.cat || filter.dir || filter.q) && <button className={BTN_GHOST} onClick={() => setFilter({ month: '', cat: '', dir: '', q: '' })}>Clear</button>}
      </div>

      <p className="text-sm text-gray-500 dark:text-violet-300/55">
        {rows.length} line{rows.length === 1 ? '' : 's'} · In <span className="font-medium tabular-nums text-green-700 dark:text-green-400">{inr(Math.round(sumIn))}</span> · Out <span className="font-medium tabular-nums text-red-600 dark:text-red-400">{inr(Math.round(sumOut))}</span>
      </p>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <table className="w-full min-w-[760px]">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30"><th className={TH}>Date</th><th className={TH}>With</th><th className={TH}>Category</th><th className={cn(TH, 'text-right')}>Out</th><th className={cn(TH, 'text-right')}>In</th><th className={cn(TH, 'text-right')}>Balance</th><th className={TH} /></tr></thead>
          <tbody>
            {rows.slice(0, shown).map((l) => (
              <tr key={l.id} className="border-b border-gray-50 align-top last:border-0 dark:border-violet-900/20">
                <td className={cn(TD, 'whitespace-nowrap')}>{dayShort(l.date)}</td>
                <td className={cn(TD, 'max-w-[18rem]')}>
                  <p className="font-medium text-gray-900 dark:text-white">{l.party}</p>
                  <p className="truncate text-xs text-gray-400 dark:text-violet-300/45" title={l.narration}>{many ? `${l.account} · ` : ''}{l.narration}</p>
                </td>
                <td className={TD}>
                  <button className={cn('rounded px-2 py-0.5 text-xs font-medium hover:ring-1 hover:ring-brand', l.byRule ? 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' : 'bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-violet-200/70')} onClick={() => setEditing(l)} title="Change category">{l.category}</button>
                </td>
                <td className={cn(NUM, 'text-red-600 dark:text-red-400')}>{l.withdrawal ? inr(l.withdrawal) : ''}</td>
                <td className={cn(NUM, 'text-green-700 dark:text-green-400')}>{l.deposit ? inr(l.deposit) : ''}</td>
                <td className={cn(NUM, 'text-gray-500 dark:text-violet-300/55')}>{inr(l.balance)}</td>
                <td className={cn(TD, 'pl-0 text-right')}><AskButton questions={questions} onOpen={(q) => go?.('questions', { q: q.id })} subject={{ about: 'BANK', key: bankKey(l), title: `${dayName(l.date)} · ${l.party} · ${l.withdrawal ? `${inr(l.withdrawal)} out` : `${inr(l.deposit)} in`}`, detail: `${l.account} · ${l.narration}` }} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-10 text-center text-sm text-gray-400">No lines match.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > shown && <div className="text-center"><button className={BTN_GHOST} onClick={() => setShown((n) => n + 400)}>Show more ({rows.length - shown} left)</button></div>}

      <div className={CARD}>
        <button className={cn(HEAD, 'hover:text-brand')} onClick={() => setShowRules((v) => !v)}>Your category rules ({data.rules.length}) {showRules ? '▴' : '▾'}</button>
        {showRules && (data.rules.length === 0 ? <p className="mt-2 text-sm text-gray-400">None yet. The Desk reads each narration itself; click a category to correct it, and the correction is kept as a rule.</p> : (
          <ul className="mt-2 divide-y divide-gray-100 dark:divide-violet-900/30">
            {data.rules.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-gray-700 dark:text-violet-200/70">Narration contains <span className="font-medium text-gray-900 dark:text-white">{r.match}</span> → <span className="font-medium text-gray-900 dark:text-white">{r.category}</span> <span className="text-xs text-gray-400">by {r.by}</span></span>
                <button className="text-gray-400 hover:text-red-600" aria-label={`Remove the rule for ${r.match}`} disabled={act.isPending} onClick={() => act.mutate({ url: `/api/finance/books/rules?id=${r.id}`, method: 'DELETE', ok: 'Rule removed' })}><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        ))}
      </div>

      {editing && <Recategorise line={editing} data={data} onClose={() => setEditing(null)} />}
    </div>
  );
}
