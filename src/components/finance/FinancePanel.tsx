'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LedgerTab } from '@/components/finance/LedgerTab';
import { RecurringTab } from '@/components/finance/RecurringTab';
import { PnlTab } from '@/components/finance/pnl/PnlTab';
import { OverviewTab } from '@/components/finance/books/OverviewTab';
import { BankTab, type BankFilter } from '@/components/finance/books/BankTab';
import { SalariesTab } from '@/components/finance/books/SalariesTab';
import { TallyTab } from '@/components/finance/books/TallyTab';
import { UploadsTab } from '@/components/finance/books/UploadsTab';
import { CashflowTab } from '@/components/finance/books/CashflowTab';
import { PendingTab } from '@/components/finance/books/PendingTab';
import { DuesTab } from '@/components/finance/books/DuesTab';
import { QuestionsTab } from '@/components/finance/books/QuestionsTab';
import { useQuestions } from '@/components/finance/books/Ask';
import { SELECT, useBooks, type BooksTab } from '@/components/finance/books/useBooks';

/**
 * Finance, built only from uploaded documents: bank statements, Razorpay salary registers and the Tally Day Book.
 * "Regular payments" (renewal reminders) stays as it was. The two earlier pages that were typed in by hand or planned
 * in a workbook ("Money in & out", "P&L & Cashflow") are still reachable from the links at the foot of the page.
 */
type Tab = BooksTab | 'questions' | 'regular' | 'ledger' | 'pnl';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['cashflow', 'Cash flow'], ['pending', 'Pending'], ['bank', 'Bank'], ['salaries', 'Salaries'], ['dues', 'Payable & paid'], ['tally', 'Tally'], ['questions', 'Questions'], ['uploads', 'Uploads'], ['regular', 'Regular payments']];
const OLD: [Tab, string][] = [['ledger', 'Manual entries'], ['pnl', 'Plan vs actual']];
const BOOKS: Tab[] = ['overview', 'cashflow', 'pending', 'bank', 'salaries', 'dues', 'tally', 'uploads'];

function Books({ tab, fy, go, filter, setFilter }: { tab: BooksTab; fy: number | null; go: (t: Tab, q?: Record<string, string>) => void; filter: BankFilter; setFilter: (f: Partial<BankFilter>) => void }) {
  const { data, isLoading, error } = useBooks(fy);
  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  if (error || !data) return <p className="py-10 text-center text-sm text-gray-500">{(error as Error | null)?.message ?? 'Could not load Finance.'}</p>;
  return (
    <div className="space-y-5">
      {data.fys.length > 1 && (
        <select className={SELECT} value={data.fy} onChange={(e) => go(tab, { fy: e.target.value })} aria-label="Financial year">
          {data.fys.map((y) => <option key={y} value={y}>FY {y}-{String((y + 1) % 100).padStart(2, '0')}</option>)}
        </select>
      )}
      {data.repeats.dropped > 0 && <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{data.repeats.dropped} bank lines were uploaded twice under another account name ({data.repeats.accounts.join(', ')}). They are counted once here. Remove that older file under Uploads to clear this note.</p>}
      {tab === 'overview' && <OverviewTab data={data} go={go} />}
      {tab === 'cashflow' && <CashflowTab data={data} go={go} />}
      {tab === 'pending' && <PendingTab data={data} go={go} />}
      {tab === 'bank' && <BankTab data={data} filter={filter} setFilter={setFilter} go={go} />}
      {tab === 'salaries' && <SalariesTab data={data} />}
      {tab === 'dues' && <DuesTab data={data} go={go} />}
      {tab === 'tally' && <TallyTab data={data} go={go} />}
      {tab === 'uploads' && <UploadsTab data={data} />}
    </div>
  );
}

export function FinancePanel() {
  const router = useRouter();
  const params = useSearchParams();
  const raw = params?.get('tab') ?? '';
  const tab: Tab = ([...TABS, ...OLD].some(([t]) => t === raw) ? raw : 'overview') as Tab;
  const fy = Number(params?.get('fy')) || null;
  const { data: qs } = useQuestions();
  const waiting = qs?.queries.filter((q) => (q.toId === qs.me ? q.status === 'OPEN' : q.status === 'ANSWERED')).length ?? 0;
  const filter: BankFilter = { month: params?.get('month') ?? '', cat: params?.get('cat') ?? '', dir: params?.get('dir') ?? '', q: params?.get('q') ?? '' };

  const url = (t: Tab, q: Record<string, string> = {}) => {
    const p = new URLSearchParams({ tab: t, ...(fy && !q.fy ? { fy: String(fy) } : {}), ...q });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/finance?${p.toString()}`;
  };
  const go = (t: Tab, q?: Record<string, string>) => router.replace(url(t, q));
  const setFilter = (f: Partial<BankFilter>) => router.replace(url('bank', { ...filter, ...f }), { scroll: false });

  return (
    <div className="space-y-5">
      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-gray-100 p-1 dark:bg-surface-dark-3">
        {TABS.map(([t, label]) => (
          <button key={t} onClick={() => go(t)} className={cn('whitespace-nowrap rounded-md px-4 py-1.5 text-sm font-medium transition-colors', tab === t ? 'bg-white text-gray-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-gray-500 hover:text-gray-700')}>{label}{t === 'questions' && waiting > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{waiting}</span>}</button>
        ))}
      </div>
      {BOOKS.includes(tab) && <Books tab={tab as BooksTab} fy={fy} go={go} filter={filter} setFilter={setFilter} />}
      {tab === 'questions' && <QuestionsTab focus={params?.get('q') ?? undefined} />}
      {tab === 'regular' && <RecurringTab />}
      {tab === 'ledger' && <LedgerTab />}
      {tab === 'pnl' && <PnlTab />}
      <p className="border-t border-gray-100 pt-4 text-xs text-gray-400 dark:border-violet-900/30 dark:text-violet-300/45">
        Earlier pages, kept as they were:{' '}
        {OLD.map(([t, label], i) => <span key={t}>{i > 0 && ' · '}<button className={cn('underline hover:text-brand', tab === t && 'text-brand')} onClick={() => go(t)}>{label}</button></span>)}
      </p>
    </div>
  );
}
