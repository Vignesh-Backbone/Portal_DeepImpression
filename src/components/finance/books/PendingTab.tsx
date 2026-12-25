'use client';

import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Side } from '@/lib/finance/books/pending';
import { StatCard, inr } from '@/components/finance/ui';
import { CARD, HEAD, NUM, TD, TH, dayName, dayShort, type BooksData } from './useBooks';
import { AskButton, useQuestions, type Question } from './Ask';

const AGE = ['0 to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days'];

function Parties({ side, kind, questions, onOpen }: { side: Side; kind: 'receive' | 'pay'; questions: Question[]; onOpen: (q: Question) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const rows = side.parties.filter((p) => all || p.left > 0);
  const who = kind === 'receive' ? 'Client' : 'Vendor';
  if (!side.parties.length) return <p className="px-4 py-6 text-sm text-gray-400">{kind === 'receive' ? 'No invoices are in the Desk for this year yet. They come from the Tally Day Book.' : 'No vendor bills are in the Desk for this year yet. They come from the Tally Day Book.'}</p>;
  return (
    <>
      <table className="mt-2 w-full min-w-[720px]">
        <thead><tr className="border-b border-gray-100 dark:border-violet-900/30">
          <th className={TH}>{who}</th><th className={cn(TH, 'text-right')}>{kind === 'receive' ? 'Invoiced' : 'Billed'}</th><th className={cn(TH, 'text-right')}>{kind === 'receive' ? 'Received' : 'Paid'}</th><th className={cn(TH, 'text-right')}>Pending</th><th className={cn(TH, 'text-right')}>Oldest</th>
        </tr></thead>
        <tbody>
          {rows.map((p) => {
            const isOpen = open === p.party;
            return (
              <Fragment key={p.party}>
                <tr className="cursor-pointer border-b border-gray-50 hover:bg-gray-50 dark:border-violet-900/20 dark:hover:bg-white/5" onClick={() => setOpen(isOpen ? null : p.party)}>
                  <td className={TD}><span className="inline-flex items-center gap-1.5 font-medium text-gray-900 dark:text-white">{isOpen ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}{p.party}</span> <span className="text-xs text-gray-400">{p.bills.length} {p.bills.length === 1 ? (kind === 'receive' ? 'invoice' : 'bill') : (kind === 'receive' ? 'invoices' : 'bills')}</span></td>
                  <td className={NUM}>{inr(Math.round(p.billed))}</td><td className={NUM}>{p.settled ? inr(Math.round(p.settled)) : '—'}</td>
                  <td className={cn(NUM, 'font-semibold', p.left > 0 ? (kind === 'receive' ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400') : 'text-gray-400')}>{p.left > 0 ? inr(Math.round(p.left)) : 'Settled'}</td>
                  <td className={cn(NUM, p.oldest > 60 ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-violet-300/55')}>{p.left > 0 ? `${p.oldest} days` : ''}</td>
                </tr>
                {isOpen && p.bills.map((b, i) => (
                  <tr key={`${b.no}${b.date}${i}`} className="border-b border-gray-50 bg-gray-50/60 dark:border-violet-900/20 dark:bg-white/5">
                    <td className={cn(TD, 'pl-10')}>{dayName(b.date)}{b.no ? ` · ${b.no}` : ''} <span className="text-xs text-gray-400">{b.source === 'MAIL' ? 'seen in mail, not in Tally yet' : ''}</span></td>
                    <td className={NUM}>{inr(Math.round(b.amount))}</td>
                    <td className={cn(NUM, 'text-gray-500 dark:text-violet-300/55')}>{b.settledOn ? `${inr(Math.round(b.settled))} · ${dayShort(b.settledOn)}${b.exact ? '' : ' (by name, amount differs)'}` : '—'}</td>
                    <td className={NUM}>{b.left > 0 ? inr(Math.round(b.left)) : ''}</td>
                    <td className={cn(TD, 'text-right')}>
                      {b.left > 0 && <AskButton questions={questions} onOpen={onOpen} subject={{ about: 'OTHER', key: `bill:${kind}:${p.party}:${b.no ?? b.date}:${b.amount}`, title: `${kind === 'receive' ? 'Invoice to' : 'Bill from'} ${p.party} · ${dayName(b.date)} · ${inr(b.amount)}`, detail: `${b.no ? `No. ${b.no} · ` : ''}pending ${inr(b.left)} · ${b.days} days old`, question: kind === 'receive' ? `${p.party}: the invoice of ${dayName(b.date)} for ${inr(b.amount)} shows ${inr(b.left)} still to be received. Has it been paid, and if not, when is it expected?` : `${p.party}: the bill of ${dayName(b.date)} for ${inr(b.amount)} shows ${inr(b.left)} still to be paid. Has it been paid, and if not, when is it due?` }} />}
                    </td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {side.parties.some((p) => p.left <= 0) && <button className="px-4 py-3 text-xs text-gray-500 underline hover:text-brand" onClick={() => setAll((v) => !v)}>{all ? 'Show only what is pending' : `Show the ${side.parties.filter((p) => p.left <= 0).length} settled as well`}</button>}
    </>
  );
}

/** What is still to come in and still to go out: invoices and bills against the bank, taxes and PF not yet paid, regular payments coming up. */
export function PendingTab({ data, go }: { data: BooksData; go: (t: 'questions' | 'dues' | 'regular', q?: Record<string, string>) => void }) {
  const p = data.pending;
  const questions = useQuestions().data?.queries ?? [];
  const onOpen = (q: Question) => go('questions', { q: q.id });
  const soon = p.upcoming.reduce((n, u) => n + u.amount, 0);
  const overdue = p.upcoming.filter((u) => u.overdue);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="To be received" value={inr(Math.round(p.receive.total))} note={`${p.receive.count} invoice${p.receive.count === 1 ? '' : 's'} from ${p.receive.parties.filter((x) => x.left > 0).length} clients`} tone="text-amber-600 dark:text-amber-400" />
        <StatCard label="To be paid to vendors" value={inr(Math.round(p.pay.total))} note={`${p.pay.count} bill${p.pay.count === 1 ? '' : 's'}`} />
        <StatCard label="Taxes, salaries and regular payments" value={inr(Math.round(soon))} note={overdue.length ? `${overdue.length} past the due date` : 'In the next 45 days'} tone={overdue.length ? 'text-red-600 dark:text-red-400' : undefined} />
        <StatCard label="In less out, if all of it moved" value={inr(Math.round(p.receive.total - p.pay.total - soon))} note="To receive, less everything to pay" tone={p.receive.total - p.pay.total - soon < 0 ? 'text-red-600 dark:text-red-400' : undefined} />
      </div>

      <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
        {p.tallyFrom
          ? <>Invoices and bills are known from <strong>{dayName(p.tallyFrom)}</strong> to <strong>{dayName(p.tallyThrough)}</strong> (the Tally Day Book uploaded so far); the bank is read up to {dayName(p.bankThrough || null)}. Money owed on invoices raised before {dayName(p.tallyFrom)} does not show here until the Day Book from 1 April is uploaded.</>
          : <>No Tally Day Book is uploaded yet, so no invoices or bills are known. Upload the Day Book from 1 April and what clients owe and what is owed to vendors appears here.</>}
      </p>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <p className="text-base font-semibold text-gray-900 dark:text-white">To be received from clients</p>
          <p className="text-xs text-gray-500 dark:text-violet-300/55">{p.receive.ageing.map((a, i) => (a ? `${AGE[i]}: ${inr(Math.round(a))}` : null)).filter(Boolean).join(' · ')}</p>
        </div>
        <p className="px-4 pt-1 text-xs text-gray-500 dark:text-violet-300/55">Each invoice is matched once to a receipt from that client in the bank: the full amount, or the amount less TDS. A receipt is never used for two invoices.</p>
        <Parties side={p.receive} kind="receive" questions={questions} onOpen={onOpen} />
      </div>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4">
          <p className="text-base font-semibold text-gray-900 dark:text-white">To be paid to vendors</p>
          <p className="text-xs text-gray-500 dark:text-violet-300/55">{p.pay.ageing.map((a, i) => (a ? `${AGE[i]}: ${inr(Math.round(a))}` : null)).filter(Boolean).join(' · ')}</p>
        </div>
        <p className="px-4 pt-1 text-xs text-gray-500 dark:text-violet-300/55">Each bill booked in Tally, matched once to a payment to that vendor in the bank.</p>
        <Parties side={p.pay} kind="pay" questions={questions} onOpen={onOpen} />
      </div>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <p className="px-4 pt-4 text-base font-semibold text-gray-900 dark:text-white">Taxes, PF, salaries and regular payments to make</p>
        {p.upcoming.length === 0 ? <p className="px-4 py-6 text-sm text-gray-400">Nothing is pending here.</p> : (
          <table className="mt-2 w-full min-w-[640px]">
            <thead><tr className="border-b border-gray-100 dark:border-violet-900/30"><th className={TH}>What</th><th className={TH}>Due</th><th className={cn(TH, 'text-right')}>Amount</th><th className={TH}>Note</th></tr></thead>
            <tbody>
              {p.upcoming.map((u, i) => (
                <tr key={`${u.name}${i}`} className="cursor-pointer border-b border-gray-50 last:border-0 hover:bg-gray-50 dark:border-violet-900/20 dark:hover:bg-white/5" onClick={() => go(u.kind === 'REGULAR' ? 'regular' : 'dues')}>
                  <td className={cn(TD, 'font-medium text-gray-900 dark:text-white')}>{u.name}</td>
                  <td className={cn(TD, 'whitespace-nowrap', u.overdue && 'font-semibold text-red-600 dark:text-red-400')}>{u.due ? dayName(u.due) : '—'}{u.overdue ? ' · overdue' : ''}</td>
                  <td className={NUM}>{u.estimate ? 'about ' : ''}{inr(Math.round(u.amount))}</td>
                  <td className={cn(TD, 'text-xs text-gray-500 dark:text-violet-300/55')}>{u.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className={cn(HEAD, 'border-t border-gray-100 px-4 py-3 normal-case tracking-normal dark:border-violet-900/30')}>GST and TDS on vendors show here once their payable is typed in under Payable &amp; paid.</p>
      </div>
    </div>
  );
}
