'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN, BTN_GHOST, INPUT } from '@/components/finance/ui';
import { CARD, HEAD, SELECT } from './useBooks';
import { AskModal, useQuestionAction, useQuestions, type Question } from './Ask';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const TONE: Record<Question['status'], [string, string]> = {
  OPEN: ['Waiting for an answer', 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'],
  ANSWERED: ['Answered', 'bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300'],
  CLOSED: ['Closed', 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-violet-200/70'],
};

function Card({ q, me, finance, focus }: { q: Question; me: string; finance: boolean; focus: boolean }) {
  const act = useQuestionAction();
  const [text, setText] = useState('');
  const [label, tone] = TONE[q.status];
  const mineToAnswer = q.toId === me && q.status === 'OPEN';
  return (
    <div id={`q-${q.id}`} className={cn(CARD, 'space-y-3', (mineToAnswer || focus) && 'ring-2 ring-brand/40')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-gray-900 dark:text-white">{q.title}</p>
          {q.detail && <p className="mt-0.5 break-all text-xs text-gray-500 dark:text-violet-300/55">{q.detail}</p>}
        </div>
        <span className={cn('whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium', tone)}>{q.status === 'OPEN' ? `Waiting for ${q.toId === me ? 'you' : q.to}` : label}</span>
      </div>
      <ul className="space-y-2">
        {q.thread.map((n, i) => (
          <li key={i} className={cn('rounded-lg px-3 py-2 text-sm', n.byId === q.toId ? 'bg-green-50/70 dark:bg-green-500/10' : 'bg-gray-50 dark:bg-white/5')}>
            <p className="text-xs text-gray-500 dark:text-violet-300/55"><span className="font-medium text-gray-700 dark:text-violet-200/80">{n.by}</span> · {when(n.at)}</p>
            <p className="mt-0.5 whitespace-pre-wrap text-gray-900 dark:text-white">{n.text}</p>
          </li>
        ))}
      </ul>
      {q.status !== 'CLOSED' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <textarea className={cn(INPUT, 'min-h-[42px] flex-1')} rows={mineToAnswer ? 3 : 1} value={text} onChange={(e) => setText(e.target.value)} placeholder={q.toId === me ? 'Your explanation' : 'Reply or ask more'} />
          <div className="flex gap-2">
            <button className={BTN} disabled={act.isPending || text.trim().length < 2} onClick={() => act.mutate({ method: 'PATCH', body: { id: q.id, text }, ok: 'Sent' }, { onSuccess: () => setText('') })}>{act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{q.toId === me ? 'Answer' : 'Reply'}</button>
            {finance && <button className={BTN_GHOST} disabled={act.isPending} onClick={() => act.mutate({ method: 'PATCH', body: { id: q.id, action: 'close' }, ok: 'Closed' })}>Close</button>}
          </div>
        </div>
      )}
      {q.status === 'CLOSED' && finance && <button className="text-xs text-gray-400 underline hover:text-brand" onClick={() => act.mutate({ method: 'PATCH', body: { id: q.id, action: 'reopen' }, ok: 'Reopened' })}>Reopen</button>}
    </div>
  );
}

/** Every question for a Finance person; only the ones put to them for anyone else. */
export function QuestionsTab({ focus }: { focus?: string }) {
  const { data, isLoading, error } = useQuestions();
  const [show, setShow] = useState<'active' | 'OPEN' | 'ANSWERED' | 'CLOSED' | 'mine'>('active');
  const [asking, setAsking] = useState(false);
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  if (error || !data) return <p className="py-10 text-center text-sm text-gray-500">{(error as Error | null)?.message ?? 'Could not load the questions.'}</p>;

  const all = data.queries;
  const rows = all.filter((q) => (show === 'active' ? q.status !== 'CLOSED' : show === 'mine' ? q.toId === data.me && q.status === 'OPEN' : q.status === show));
  const count = (s: Question['status']) => all.filter((q) => q.status === s).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select className={SELECT} value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Which questions">
            <option value="active">Open and answered ({count('OPEN') + count('ANSWERED')})</option>
            <option value="mine">Waiting for me ({all.filter((q) => q.toId === data.me && q.status === 'OPEN').length})</option>
            <option value="OPEN">Waiting for an answer ({count('OPEN')})</option>
            <option value="ANSWERED">Answered, to review ({count('ANSWERED')})</option>
            <option value="CLOSED">Closed ({count('CLOSED')})</option>
          </select>
          <p className={HEAD}>{data.finance ? 'Every question raised in Finance' : 'Entries you were asked to explain'}</p>
        </div>
        {data.finance && <button className={BTN_GHOST} onClick={() => setAsking(true)}>Ask something else</button>}
      </div>
      {rows.length === 0 && <p className={cn(CARD, 'py-12 text-center text-sm text-gray-500')}>{all.length === 0 && data.finance ? 'No questions yet. Use the ask button beside a bank line or a payable that does not match, and the person you choose is told on their bell.' : 'Nothing here.'}</p>}
      {rows.map((q) => <Card key={q.id} q={q} me={data.me} finance={data.finance} focus={focus === q.id} />)}
      {asking && <AskModal subject={{ about: 'OTHER', key: `other:${Date.now()}`, title: 'A general finance question' }} onClose={() => setAsking(false)} />}
    </div>
  );
}
