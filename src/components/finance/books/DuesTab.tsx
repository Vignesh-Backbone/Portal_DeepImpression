'use client';

import { useState } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DueComponent, DueRow, DueStatus } from '@/lib/finance/books/dues';
import { dueQuestion } from '@/lib/finance/books/keys';
import { BTN, BTN_GHOST, Field, INPUT, Modal, StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, NUM, TD, TH, dayShort, monthLong, monthName, useBooksAction, type BooksData } from './useBooks';
import { AskButton, useQuestions, type Question } from './Ask';

const STATUS: Record<DueStatus, [string, string]> = {
  MATCHED: ['Paid in full', 'text-green-700 dark:text-green-400'],
  SHORT: ['Paid short', 'font-semibold text-amber-600 dark:text-amber-400'],
  OVER: ['Paid more', 'font-semibold text-amber-600 dark:text-amber-400'],
  NOT_SEEN: ['No payment seen', 'font-semibold text-red-600 dark:text-red-400'],
  NOT_DUE: ['Not due yet', 'text-gray-500 dark:text-violet-300/55'],
  PAID_ONLY: ['Payable not known', 'text-gray-500 dark:text-violet-300/55'],
  VIA_PAYROLL: ['Through Razorpay', 'text-gray-500 dark:text-violet-300/55'],
  HELD: ['Held by the company', 'text-gray-500 dark:text-violet-300/55'],
};

function TypeIn({ c, row, onClose }: { c: DueComponent; row: { month: string; due: number | null }; onClose: () => void }) {
  const act = useBooksAction();
  const [v, setV] = useState(row.due == null ? '' : String(row.due));
  const amount = v.trim() === '' ? null : Number(v.replace(/[, ₹]/g, ''));
  const bad = amount != null && (!Number.isFinite(amount) || amount < 0);
  return (
    <Modal title={`${c.name} payable · ${monthLong(row.month)}`} onClose={onClose} footer={<>
      <button className={BTN_GHOST} onClick={onClose}>Cancel</button>
      <button className={BTN} disabled={act.isPending || bad} onClick={() => act.mutate({ url: '/api/finance/books/dues', body: { component: c.key, month: row.month, amount }, ok: amount == null ? 'Figure removed' : 'Saved' }, { onSuccess: onClose })}>{act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Save</button>
    </>}>
      <Field label="Payable as per the return (₹)" hint={c.key === 'GST' ? 'From GSTR-3B for this month: the tax paid in cash, after input credit. Leave empty to remove the figure.' : 'From the TDS working for this month: the total deducted from vendors, rent and professionals. Leave empty to remove the figure.'}>
        <input className={INPUT} inputMode="decimal" autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="0" />
      </Field>
    </Modal>
  );
}

function Component({ c, questions, onOpen }: { c: DueComponent; questions: Question[]; onOpen: (q: Question) => void }) {
  const [typing, setTyping] = useState<DueRow | null>(null);
  const typed = c.source === 'TYPED';
  return (
    <div className={cn(CARD, 'overflow-x-auto p-0')}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
        <p className="text-base font-semibold text-gray-900 dark:text-white">{c.name}</p>
        {c.open > 0 && <span className="rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">{c.open} month{c.open === 1 ? '' : 's'} not matching</span>}
      </div>
      <p className="px-4 pt-1 text-xs text-gray-500 dark:text-violet-300/55">{c.how}</p>
      {c.rows.length === 0 ? <p className="px-4 py-6 text-sm text-gray-400">Nothing for this year yet.</p> : (
        <table className="mt-3 w-full min-w-[720px]">
          <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
            <th className={TH}>For</th><th className={cn(TH, 'text-right')}>Payable</th>{c.bank && <><th className={cn(TH, 'text-right')}>Paid</th><th className={TH}>Paid on</th><th className={cn(TH, 'text-right')}>Difference</th></>}<th className={TH}>Status</th><th className={TH} />
          </tr></thead>
          <tbody>
            {c.rows.map((r) => {
              const [label, tone] = STATUS[r.status];
              const title = `${c.name} · ${monthLong(r.month)}`;
              return (
                <tr key={r.month} className="border-b border-gray-50 align-top last:border-0 dark:border-violet-900/20">
                  <td className={cn(TD, 'whitespace-nowrap font-medium text-gray-900 dark:text-white')}>{monthName(r.month)}</td>
                  <td className={NUM}>
                    {r.due == null ? (typed ? <button className="text-xs font-medium text-brand underline" onClick={() => setTyping(r)}>Type it in</button> : '—') : (
                      <span className="inline-flex items-center gap-1.5">{inr(r.due)}{typed && <button className="text-gray-400 hover:text-brand" aria-label="Change the payable" onClick={() => setTyping(r)}><Pencil className="h-3 w-3" /></button>}</span>
                    )}
                    {r.parts.length > 0 && <p className="text-xs font-normal text-gray-400">{r.parts.map(([k, v]) => `${k} ${inr(v)}`).join(' + ')}</p>}
                    {r.typedBy && <p className="text-xs font-normal text-gray-400">typed in by {r.typedBy}</p>}
                  </td>
                  {c.bank && <>
                    <td className={NUM}>{r.paid ? inr(r.paid) : '—'}</td>
                    <td className={cn(TD, 'whitespace-nowrap')} title={r.payments.map((p) => p.narration).join('\n')}>{r.payments.length === 0 ? '—' : r.payments.length > 2 ? `${dayShort(r.payments[0].date)} + ${r.payments.length - 1} more` : r.payments.map((p) => dayShort(p.date)).join(', ')}</td>
                    <td className={cn(NUM, r.gap && Math.abs(r.gap) > 10 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400')}>{r.gap == null ? '—' : r.gap === 0 ? '0' : `${r.gap > 0 ? '+' : ''}${inr(r.gap)}`}</td>
                  </>}
                  <td className={cn(TD, 'whitespace-nowrap', tone)}>{label}</td>
                  <td className={cn(TD, 'text-right')}>
                    <AskButton questions={questions} onOpen={onOpen} label={['SHORT', 'OVER', 'NOT_SEEN'].includes(r.status) ? 'Ask' : undefined}
                      subject={{ about: 'DUE', key: r.key, title, detail: `Payable ${r.due == null ? 'not known' : inr(r.due)}${c.bank ? ` · paid ${inr(r.paid)}${r.payments.length ? ` on ${r.payments.map((p) => dayShort(p.date)).join(', ')}` : ''}` : ''}`, question: dueQuestion(c.name, monthLong(r.month), r, inr) }} />
                  </td>
                </tr>
              );
            })}
            {c.bank && c.due > 0 && (
              <tr className="bg-gray-50 font-semibold dark:bg-white/5"><td className={cn(TD, 'font-semibold text-gray-900 dark:text-white')}>Months with a payable</td><td className={NUM}>{inr(c.due)}</td><td className={NUM}>{inr(c.paid)}</td><td className={TD} /><td className={NUM}>{inr(c.paid - c.due)}</td><td className={TD} /><td className={TD} /></tr>
            )}
            {!c.bank && <tr className="bg-gray-50 font-semibold dark:bg-white/5"><td className={cn(TD, 'font-semibold text-gray-900 dark:text-white')}>Total</td><td className={NUM}>{inr(c.due)}</td><td className={TD} /><td className={TD} /></tr>}
          </tbody>
        </table>
      )}
      {c.earlier.length > 0 && <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-violet-900/30 dark:text-violet-300/55">Also paid this year, for a month before it: {c.earlier.map((p) => `${inr(p.amount)} on ${dayShort(p.date)}`).join(', ')}.</p>}
      {typing && <TypeIn c={c} row={typing} onClose={() => setTyping(null)} />}
    </div>
  );
}

/** Each thing the company owes out of salaries and sales (PF, TDS, PT, GST), month by month: what was payable, what left the bank. */
export function DuesTab({ data, go }: { data: BooksData; go: (t: 'questions', q?: Record<string, string>) => void }) {
  const { data: qs } = useQuestions();
  const questions = qs?.queries ?? [];
  const list = data.dues;
  const open = list.reduce((n, c) => n + c.open, 0);
  const pf = list.find((c) => c.key === 'PF'), gst = list.find((c) => c.key === 'GST'), tdsS = list.find((c) => c.key === 'TDS_SALARY'), tdsO = list.find((c) => c.key === 'TDS_OTHER');
  const paidAll = (c?: DueComponent) => (c ? c.rows.reduce((n, r) => n + r.paid, 0) + c.earlier.reduce((n, p) => n + p.amount, 0) : 0);
  const waiting = questions.filter((q) => q.status === 'OPEN').length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Months not matching" value={String(open)} note={open ? 'Payable and paid differ: ask the person who paid it' : 'Every payable with a figure is matched'} tone={open ? 'text-amber-600 dark:text-amber-400' : undefined} />
        <StatCard label={`PF paid · FY ${data.fyLabel}`} value={inr(paidAll(pf))} note={pf && pf.due ? `Payable ${inr(pf.due)} for the months with a register` : undefined} />
        <StatCard label="GST paid" value={inr(paidAll(gst))} note="Payable needs the GSTR-3B figure" />
        <StatCard label="TDS" value={inr((tdsS?.due ?? 0) + paidAll(tdsO))} note={`On salaries ${inr(tdsS?.due ?? 0)} (through Razorpay) · on vendors ${inr(paidAll(tdsO))} paid`} />
      </div>
      {waiting > 0 && <button className="text-sm font-medium text-brand underline" onClick={() => go('questions')}>{waiting} question{waiting === 1 ? '' : 's'} waiting for an answer</button>}
      {list.map((c) => <Component key={c.key} c={c} questions={questions} onOpen={(q) => go('questions', { q: q.id })} />)}
      <p className={cn(HEAD, 'normal-case tracking-normal')}>A late payment is matched to the oldest month still unpaid. Months before the first salary register show what was paid, with no payable to compare.</p>
    </div>
  );
}
