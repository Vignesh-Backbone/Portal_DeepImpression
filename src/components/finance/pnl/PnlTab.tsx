'use client';

import { useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, FileSpreadsheet, FolderOpen, Landmark, Loader2, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { BTN, BTN_GHOST, Field, INPUT, Modal, StatCard, inr } from '@/components/finance/ui';
import { PnlLines } from './PnlLines';
import { Cashflow, CashflowCards } from './Cashflow';
import { PNL_FOLDERS } from './folders';
import { dayName, lakh, monthName, usePnl, usePnlAction, type PnlData } from './usePnl';
import { PERIODS, rollup, type Period } from '@/lib/finance/pnl/periods';

type View = 'cashflow' | 'months' | 'income' | 'expense' | 'receivables' | 'bank' | 'match' | 'docs' | 'uploads';
type UploadKind = 'TALLY' | 'BANK' | 'PLAN';

const CARD = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const TH = 'px-3 py-2.5 text-right';
const TD = 'px-3 py-2 text-right tabular-nums';

/** Finance → P&L & Cashflow: the year's plan against actuals from Tally, receivables, and bank balances. Admins only. */
export function PnlTab() {
  const [fy, setFy] = useState<number | null>(null);
  const [view, setView] = useState<View>('cashflow');
  const [period, setPeriod] = useState<Period>('month');
  const [upload, setUpload] = useState<UploadKind | null>(null);
  const { data, isLoading, error } = usePnl(fy);

  if (isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  if (error || !data) return <p className="py-10 text-center text-sm text-gray-500">{(error as Error | null)?.message ?? 'Could not load P&L & Cashflow.'}</p>;

  const noPlan = data.lines.length === 0;
  // the tables below show months, quarters or the whole year; the cards above always add up the months with actuals
  const shown = rollup(data, period);
  const periodic = view === 'cashflow' || view === 'months' || view === 'income' || view === 'expense';
  const done = data.monthly.filter((m) => m.incomeActual != null);
  const sum = (f: (m: PnlData['monthly'][number]) => number | null) => done.reduce((n, m) => n + (f(m) ?? 0), 0);
  const incA = sum((m) => m.incomeActual), incP = sum((m) => m.incomePlan), expA = sum((m) => m.expenseActual), expP = sum((m) => m.expensePlan);
  const owed = data.receivables.reduce((n, r) => n + Math.max(0, r.outstanding), 0);
  const VIEWS: [View, string][] = [
    ['cashflow', 'Cashflow: invoice, GST, TDS'], ['months', 'Plan vs actual'], ['income', 'Income'], ['expense', 'Expenses'], ['receivables', 'Receivables'], ['bank', 'Bank'],
    ['match', `Not matched${data.unmapped.length ? ` (${data.unmapped.length})` : ''}`], ['docs', `From mail${data.docs.length ? ` (${data.docs.length})` : ''}`], ['uploads', 'Uploads'],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(INPUT, 'w-auto')} value={data.fy} onChange={(e) => setFy(Number(e.target.value))} aria-label="Financial year">
          {[...new Set([...data.fys, data.fy])].sort().map((y) => <option key={y} value={y}>FY {y}-{String((y + 1) % 100).padStart(2, '0')}</option>)}
        </select>
        <TallyFrom data={data} />
        <span className="text-xs text-gray-400">{data.tallyThrough ? `Tally up to ${dayName(data.tallyThrough)}` : 'No Tally upload yet'}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className={BTN} onClick={() => setUpload('TALLY')}><Upload className="h-4 w-4" /> Tally Day Book</button>
          <button className={BTN} onClick={() => setUpload('BANK')}><Landmark className="h-4 w-4" /> Bank statement</button>
          <button className={BTN_GHOST} onClick={() => setUpload('PLAN')}><FileSpreadsheet className="h-4 w-4" /> {noPlan ? 'Import plan' : 'Re-import plan'}</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-violet-900/40 dark:bg-surface-dark-3">
        <span className="flex items-center gap-1.5 text-gray-500 dark:text-violet-300/55"><FolderOpen className="h-4 w-4" />Weekly files on Drive:</span>
        <a href={PNL_FOLDERS.tally} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline dark:text-violet-200">Tally Day Book<ExternalLink className="h-3 w-3" /></a>
        <a href={PNL_FOLDERS.bank} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline dark:text-violet-200">Bank Statements<ExternalLink className="h-3 w-3" /></a>
        <span className="text-xs text-gray-400">Keep each week&apos;s file there, then upload it here to update the numbers.</span>
      </div>

      {noPlan && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900 dark:border-violet-900/40 dark:bg-violet-500/10 dark:text-violet-200">
          <p className="font-semibold">Start by importing the plan</p>
          <p className="mt-0.5">Upload the cashflow workbook (Backbone_Cashflow_FY27…xlsx). The Plan columns of its Income and Expenses sheets become the plan here, and you can change any figure after that. Actuals come from the weekly Tally and bank uploads.</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Bank balance" value={data.balances.length ? inr(data.bankTotal) : '—'} note={data.balances.length ? `${data.balances.length} account${data.balances.length > 1 ? 's' : ''} · latest statements` : 'Upload a bank statement'} />
        <StatCard label="Income so far" value={done.length ? inr(Math.round(incA)) : '—'} note={done.length ? `Plan ${inr(Math.round(incP))} · ${pct(incA, incP)}` : 'Upload a Tally Day Book'} tone={done.length && incA < incP ? 'text-rose-600' : undefined} />
        <StatCard label="Expenses so far" value={done.length ? inr(Math.round(expA)) : '—'} note={done.length ? `Plan ${inr(Math.round(expP))} · ${pct(expA, expP)}` : undefined} tone={done.length && expA > expP ? 'text-rose-600' : undefined} />
        <StatCard label="Profit so far" value={done.length ? inr(Math.round(incA - expA)) : '—'} note={done.length ? `Plan ${inr(Math.round(incP - expP))} · ${done.length} month${done.length > 1 ? 's' : ''}` : undefined} tone={done.length ? (incA - expA < 0 ? 'text-red-600' : 'text-green-600') : undefined} />
        <StatCard label="To collect" value={data.receivables.length ? inr(Math.round(owed)) : '—'} note={data.docs.some((d) => d.state === 'COUNTED' && d.kind === 'SALES') ? "Invoiced in Tally or by mail, not yet received" : "Invoiced in Tally, not yet received"} />
      </div>

      <CashflowCards data={data} />

      {data.unmapped.length > 0 && view !== 'match' && (
        <button onClick={() => setView('match')} className="flex w-full items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 hover:bg-amber-100/70">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {data.unmapped.length} Tally ledger{data.unmapped.length > 1 ? 's are' : ' is'} not matched to a plan line yet ({inr(Math.round(data.unmapped.reduce((n, u) => n + u.total, 0)))}), so {data.unmapped.length > 1 ? 'they are' : 'it is'} left out of the actuals. Match them →
        </button>
      )}

      <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-lg bg-gray-100 p-1 dark:bg-surface-dark-3">
        {VIEWS.map(([v, label]) => (
          <button key={v} onClick={() => setView(v)} className={cn('whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors', view === v ? 'bg-white text-gray-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-gray-500 hover:text-gray-700')}>{label}</button>
        ))}
      </div>

      {periodic && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-violet-300/55">Show by</span>
          <div className="flex gap-1 rounded-lg bg-gray-100 p-1 dark:bg-surface-dark-3" role="group" aria-label="Show by month, quarter or financial year">
            {PERIODS.map(([p, label]) => (
              <button key={p} onClick={() => setPeriod(p)} aria-pressed={period === p} className={cn('rounded-md px-3 py-1 text-xs font-medium transition-colors', period === p ? 'bg-white text-gray-900 shadow-sm dark:bg-surface-dark-2 dark:text-white' : 'text-gray-500 hover:text-gray-700 dark:text-violet-300/60')}>{label}</button>
            ))}
          </div>
          {period !== 'month' && <span className="text-xs text-gray-400">Plan is the whole {period === 'fy' ? 'year' : 'quarter'}; actual adds up the months that are in. A period still in progress says how many of its months are in.</span>}
        </div>
      )}

      {view === 'cashflow' && <Cashflow data={shown} coverage={shown.coverage} />}
      {view === 'months' && <Months data={shown} coverage={shown.coverage} />}
      {view === 'income' && <PnlLines data={shown} kind="INCOME" coverage={shown.coverage} editable={period === 'month'} />}
      {view === 'expense' && <PnlLines data={shown} kind="EXPENSE" coverage={shown.coverage} editable={period === 'month'} />}
      {view === 'receivables' && <Receivables data={data} />}
      {view === 'bank' && <Bank data={data} />}
      {view === 'match' && <Match data={data} />}
      {view === 'docs' && <Docs data={data} />}
      {view === 'uploads' && <Uploads data={data} />}

      {upload && <UploadModal kind={upload} data={data} onClose={() => setUpload(null)} />}
    </div>
  );
}

/** From which month actuals come from Tally; earlier months use the workbook's Actual columns. */
function TallyFrom({ data }: { data: PnlData }) {
  const act = usePnlAction();
  const value = data.tallyFrom ?? '';
  return (
    <label className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-violet-300/55" title="Months before this use the Actual columns of the cashflow workbook">
      Actuals from Tally from
      <select className={cn(INPUT, 'w-auto py-1 text-xs')} value={value} disabled={act.isPending}
        onChange={(e) => act.mutate({ url: '/api/finance/pnl/settings', method: 'PATCH', body: { tallyFrom: e.target.value || null }, ok: e.target.value ? `Tally from ${monthName(e.target.value)}; earlier months use the workbook` : 'Tally for every month' })}>
        <option value="">the start (no workbook actuals)</option>
        {data.months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
      </select>
    </label>
  );
}

const DOC_STATE: Record<string, { label: string; tone: string; hint: string }> = {
  COUNTED: { label: 'Counted', tone: 'bg-violet-100 text-violet-800 dark:text-violet-300', hint: 'No Tally upload covers this date yet, so it is in the numbers for now' },
  IN_TALLY: { label: 'In Tally', tone: 'bg-emerald-100 text-emerald-800', hint: 'Tally has it, so only the Tally voucher is counted' },
  NOT_IN_TALLY: { label: 'Not in Tally', tone: 'bg-amber-100 text-amber-900', hint: 'Tally covers this date but has no matching voucher. Not counted: check why it was not booked' },
  WORKBOOK: { label: 'Workbook month', tone: 'bg-gray-100 text-gray-600 dark:text-gray-400', hint: 'This month takes its actuals from the cashflow workbook' },
  IGNORED: { label: 'Left out', tone: 'bg-gray-100 text-gray-500', hint: 'Left out by an admin' },
};

/** Invoices and bills seen in mail (info@ in CC), and where each stands against Tally and the bank. */
function Docs({ data }: { data: PnlData }) {
  const act = usePnlAction();
  const counted = data.docs.filter((d) => d.state === 'COUNTED');
  const missing = data.docs.filter((d) => d.state === 'NOT_IN_TALLY');
  const sum = (k: string) => counted.filter((d) => d.kind === k).reduce((n, d) => n + d.amount, 0);
  return (
    <div className="space-y-4">
      <div className={cn(CARD, 'p-4 text-sm text-gray-600 dark:text-violet-200/80')}>
        <p>Every invoice sent to a client and every bill received with <span className="font-medium">info@backboneindia.com</span> in CC is recorded here by itself. It counts in the numbers only until a Tally Day Book covers its date. After that Tally is the record, so nothing is counted twice. Bank statements only mark it paid.</p>
        <p className="mt-1.5 text-xs text-gray-400">Counted now: {counted.length} ({inr(Math.round(sum('SALES')))} invoiced, {inr(Math.round(sum('PURCHASE')))} in bills, both with GST){missing.length ? ` · ${missing.length} not found in Tally` : ''}</p>
      </div>
      <div className={cn(CARD, 'overflow-x-auto')}>
        {data.docs.length === 0 ? <Empty text="Nothing has come in by mail yet. Keep info@backboneindia.com in CC on invoices and bills." /> : (
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
              <tr><th className="px-3 py-2.5 text-left">Date</th><th className="px-3 py-2.5 text-left">Type</th><th className="px-3 py-2.5 text-left">Party</th><th className="px-3 py-2.5 text-left">No.</th><th className={TH}>Amount</th><th className="px-3 py-2.5 text-left">Status</th><th className="px-3 py-2.5 text-left">Paid</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
              {data.docs.map((d) => {
                const st = DOC_STATE[d.state] ?? DOC_STATE.COUNTED;
                return (
                  <tr key={d.id} className={d.state === 'IGNORED' ? 'opacity-60' : undefined}>
                    <td className="whitespace-nowrap px-3 py-2">{dayName(d.date)}</td>
                    <td className="px-3 py-2">{d.kind === 'SALES' ? 'Client invoice' : 'Bill'}</td>
                    <td className="px-3 py-2"><p className="font-medium text-gray-900 dark:text-white">{d.party}</p>{!d.lineId && d.state === 'COUNTED' && <p className="text-xs text-amber-700">Not matched to a plan line yet: see Not matched</p>}{d.subject && <p className="max-w-xs truncate text-xs text-gray-400" title={d.subject}>{d.subject}</p>}</td>
                    <td className="px-3 py-2 text-gray-500">{d.docNo ?? '—'}</td>
                    <td className={TD}>{inr(d.amount)}</td>
                    <td className="px-3 py-2"><span title={st.hint} className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', st.tone)}>{st.label}{d.tallyDate ? ` · ${dayName(d.tallyDate)}` : ''}</span></td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-500">{d.paidOn ? dayName(d.paidOn) : '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button className={cn(BTN_GHOST, 'px-3 py-1.5')} disabled={act.isPending} title={d.state === 'IGNORED' ? 'Count it again' : 'Read wrongly, a quotation, or not ours'}
                        onClick={() => act.mutate({ url: `/api/finance/pnl/docs/${d.id}`, method: 'PATCH', body: { ignored: d.state !== 'IGNORED' }, ok: d.state === 'IGNORED' ? 'Brought back' : 'Left out' })}>{d.state === 'IGNORED' ? 'Bring back' : 'Leave out'}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const pct = (a: number, p: number) => (p ? `${Math.round((a / p) * 100)}% of plan` : 'no plan');

function Months({ data, coverage = {} }: { data: PnlData; coverage?: Record<string, [number, number]> }) {
  const part = (k: string) => (coverage[k] && coverage[k][0] > 0 && coverage[k][0] < coverage[k][1] ? coverage[k] : null);
  const net = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
  return (
    <div className={cn(CARD, 'overflow-x-auto')}>
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
          <tr>
            <th className="px-3 py-2.5 text-left">{data.months[0]?.length === 7 ? 'Month' : 'Period'}</th>
            <th className={TH}>Income plan</th><th className={TH}>Income actual</th>
            <th className={TH}>Expense plan</th><th className={TH}>Expense actual</th>
            <th className={TH}>Profit plan</th><th className={TH}>Profit actual</th>
            <th className={TH}>Received</th><th className={TH}>Paid</th>
            <th className={TH}>Bank in</th><th className={TH}>Bank out</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
          {data.monthly.map((m, i) => {
            const pa = net(m.incomeActual, m.expenseActual), pt = part(m.month);
            return (
              <tr key={m.month}>
                <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{monthName(m.month)}{pt && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-normal text-amber-700" title="Actuals so far; the plan is for the whole period">{pt[0]} of {pt[1]} months in</span>}{data.actualSource[i] === 'WORKBOOK' && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-normal text-gray-500 dark:bg-white/10" title="Actuals from the cashflow workbook">sheet</span>}</td>
                <td className={cn(TD, 'text-gray-500')}>{lakh(m.incomePlan)}</td>
                <td className={cn(TD, m.incomeActual == null ? 'text-gray-300' : pt ? 'text-gray-900 dark:text-white' : m.incomeActual >= m.incomePlan ? 'text-emerald-700' : 'text-rose-600')}>{lakh(m.incomeActual)}</td>
                <td className={cn(TD, 'text-gray-500')}>{lakh(m.expensePlan)}</td>
                <td className={cn(TD, m.expenseActual == null ? 'text-gray-300' : pt ? 'text-gray-900 dark:text-white' : m.expenseActual <= m.expensePlan ? 'text-emerald-700' : 'text-rose-600')}>{lakh(m.expenseActual)}</td>
                <td className={cn(TD, 'text-gray-500')}>{lakh(m.incomePlan - m.expensePlan)}</td>
                <td className={cn(TD, 'font-medium', pa == null ? 'text-gray-300' : pa < 0 ? 'text-red-600' : 'text-gray-900 dark:text-white')}>{lakh(pa)}</td>
                <td className={cn(TD, 'text-gray-600 dark:text-violet-200/70')}>{lakh(m.receipts)}</td>
                <td className={cn(TD, 'text-gray-600 dark:text-violet-200/70')}>{lakh(m.payments)}</td>
                <td className={cn(TD, 'text-gray-600 dark:text-violet-200/70')}>{lakh(m.bankIn)}</td>
                <td className={cn(TD, 'text-gray-600 dark:text-violet-200/70')}>{lakh(m.bankOut)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-400 dark:border-violet-900/30">Income and expenses are before GST. Months marked "sheet" use the Actual columns of the cashflow workbook; later months use Tally. Received / Paid are Tally Receipt and Payment vouchers. Bank in / out are from the uploaded statements, all accounts.</p>
    </div>
  );
}

function Receivables({ data }: { data: PnlData }) {
  const lineName = new Map(data.lines.map((l) => [l.id, l.name]));
  if (!data.receivables.length) return <Empty text="Upload a Tally Day Book with Sales and Receipt vouchers to see who owes what." />;
  return (
    <div className={cn(CARD, 'overflow-x-auto')}>
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
          <tr><th className="px-3 py-2.5 text-left">Party (Tally)</th><th className={TH}>Invoiced</th><th className={TH}>Received</th><th className={TH}>Outstanding</th><th className={TH}>Last invoice</th><th className={TH}>Last receipt</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
          {data.receivables.map((r) => (
            <tr key={r.party}>
              <td className="px-3 py-2"><p className="font-medium text-gray-900 dark:text-white">{r.party}</p>{r.lineId && lineName.get(r.lineId) !== r.party && <p className="text-xs text-gray-400">{lineName.get(r.lineId)}</p>}</td>
              <td className={TD}>{inr(r.invoiced)}</td>
              <td className={TD}>{inr(r.received)}</td>
              <td className={cn(TD, 'font-semibold', r.outstanding > 0 ? 'text-rose-600' : 'text-emerald-700')}>{inr(r.outstanding)}</td>
              <td className={cn(TD, 'text-gray-500')}>{dayName(r.lastInvoice)}</td>
              <td className={cn(TD, 'text-gray-500')}>{dayName(r.lastReceipt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-400 dark:border-violet-900/30">Invoices (with GST) less credit notes less receipts, over the Day Books uploaded so far. Opening balances from before the first upload are not included, and TDS deducted by the client shows as still outstanding.</p>
    </div>
  );
}

function Bank({ data }: { data: PnlData }) {
  if (!data.balances.length) return <Empty text="Upload a bank statement to see the actual balance. Upload one per account each week." />;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {data.balances.map((b) => (
        <div key={b.account} className={cn(CARD, 'p-4')}>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">{b.account}</p>
          <p className={cn('mt-2 text-2xl font-semibold tabular-nums', (b.balance ?? 0) < 0 ? 'text-red-600' : 'text-gray-900 dark:text-white')}>{inr(b.balance)}</p>
          <p className="mt-1 text-xs text-gray-400">As of {dayName(b.asOf)}</p>
          <p className="mt-3 border-t border-gray-100 pt-3 text-sm text-gray-500 dark:border-violet-900/30">{monthName(b.asOf.slice(0, 7))}: in <span className="tabular-nums text-emerald-700">{inr(b.monthIn)}</span> · out <span className="tabular-nums text-rose-600">{inr(b.monthOut)}</span></p>
        </div>
      ))}
    </div>
  );
}

function Match({ data }: { data: PnlData }) {
  const act = usePnlAction();
  const [pick, setPick] = useState<Record<string, string>>({});
  return (
    <div className="space-y-4">
      <div className={CARD}>
        {data.unmapped.length === 0 ? <Empty text={data.tallyThrough ? 'Every Tally ledger is matched. New clients or costs will show up here after an upload.' : 'Upload a Tally Day Book first.'} /> : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
              <tr><th className="px-3 py-2.5 text-left">Tally ledger</th><th className={TH}>Vouchers</th><th className={TH}>Total</th><th className="px-3 py-2.5 text-left">Counts towards</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
              {data.unmapped.map((u) => {
                const k = u.side + u.ledger;
                const options = data.lines.filter((l) => l.kind === u.side);
                return (
                  <tr key={k}>
                    <td className="px-3 py-2"><p className="font-medium text-gray-900 dark:text-white">{u.ledger}</p><p className="text-xs text-gray-400">{u.side === 'INCOME' ? 'Sales / credit notes' : 'Bills / payments / journals'} · last {dayName(u.last)}</p></td>
                    <td className={TD}>{u.count}</td>
                    <td className={TD}>{inr(u.total)}</td>
                    <td className="px-3 py-2">
                      <select className={cn(INPUT, 'py-1.5')} value={pick[k] ?? ''} onChange={(e) => setPick({ ...pick, [k]: e.target.value })}>
                        <option value="">Choose a {u.side === 'INCOME' ? 'client' : 'cost'} line…</option>
                        {[...new Set(options.map((o) => o.section))].map((s) => (
                          <optgroup key={s} label={s}>{options.filter((o) => o.section === s).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</optgroup>
                        ))}
                      </select>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button className={cn(BTN, 'px-3 py-1.5')} disabled={!pick[k] || act.isPending} onClick={() => act.mutate({ url: '/api/finance/pnl/map', body: { ledger: u.ledger, lineId: pick[k] }, ok: `${u.ledger} matched` })}>Match</button>
                      <button className={cn(BTN_GHOST, 'ml-1.5 px-3 py-1.5')} disabled={act.isPending} title="Bank, cash, loans, GST or other ledgers that are not income or cost" onClick={() => act.mutate({ url: '/api/finance/pnl/map', body: { ledger: u.ledger, ignore: true }, ok: `${u.ledger} left out` })}>Leave out</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-xs text-gray-400">Matching remembers the ledger name, so future uploads count it automatically. A client or cost that is not in the plan yet can be added from the Income or Expenses view first.</p>
      {data.ignored.length > 0 && (
        <div className={cn(CARD, 'p-4')}>
          <p className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-violet-300/55">Left out of the P&L</p>
          <div className="flex flex-wrap gap-1.5">
            {data.ignored.map((l) => (
              <button key={l} disabled={act.isPending} onClick={() => act.mutate({ url: '/api/finance/pnl/map', body: { ledger: l, ignore: false }, ok: `${l} brought back` })}
                className="rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-600 hover:bg-violet-50 hover:text-brand dark:bg-white/10 dark:text-violet-200" title="Bring back">{l} ↺</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Uploads({ data }: { data: PnlData }) {
  const act = usePnlAction();
  const KIND: Record<string, string> = { TALLY: 'Tally Day Book', BANK: 'Bank statement', PLAN: 'Plan workbook' };
  if (!data.uploads.length) return <Empty text="Nothing uploaded yet." />;
  return (
    <div className={cn(CARD, 'overflow-x-auto')}>
      <table className="w-full min-w-[700px] text-sm">
        <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/[0.03] dark:text-violet-300/55">
          <tr><th className="px-3 py-2.5 text-left">File</th><th className="px-3 py-2.5 text-left">Covers</th><th className={TH}>Rows</th><th className="px-3 py-2.5 text-left">By</th><th /></tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-violet-900/30">
          {data.uploads.map((u) => (
            <tr key={u.id}>
              <td className="px-3 py-2"><p className="font-medium text-gray-900 dark:text-white">{u.fileName}</p><p className="text-xs text-gray-400">{KIND[u.kind] ?? u.kind}{u.account ? ` · ${u.account}` : ''}</p></td>
              <td className="px-3 py-2 text-gray-600 dark:text-violet-200/70">{u.kind === 'PLAN' ? `FY ${u.from?.slice(0, 4)}` : `${dayName(u.from)} – ${dayName(u.to)}`}</td>
              <td className={TD}>{u.rows}{u.replaced ? <span className="block text-xs text-gray-400">replaced {u.replaced}</span> : null}</td>
              <td className="px-3 py-2 text-gray-500">{u.by}<p className="text-xs text-gray-400">{new Date(u.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p></td>
              <td className="px-3 py-2 text-right">
                {u.kind !== 'PLAN' && (
                  <button className={cn(BTN_GHOST, 'px-2')} aria-label="Remove upload" disabled={act.isPending}
                    onClick={() => { if (window.confirm(`Remove the ${u.rows} rows that "${u.fileName}" added? Rows it replaced from an earlier upload do not come back; upload that file again if needed.`)) act.mutate({ url: `/api/finance/pnl/upload?id=${u.id}`, method: 'DELETE', ok: 'Upload removed' }); }}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UploadModal({ kind, data, onClose }: { kind: UploadKind; data: PnlData; onClose: () => void }) {
  const act = usePnlAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [account, setAccount] = useState(data.accounts[0] ?? '');
  const title = kind === 'TALLY' ? 'Upload Tally Day Book' : kind === 'BANK' ? 'Upload bank statement' : 'Import plan from workbook';

  const send = () => {
    if (!file) return;
    if (kind === 'PLAN' && data.lines.length && !window.confirm('This replaces the plan figures with the ones in the workbook, including any you changed here. Tally names already matched to a line are kept when the line has the same name. Go ahead?')) return;
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    if (kind === 'BANK') form.append('account', account);
    act.mutate({ url: kind === 'PLAN' ? '/api/finance/pnl/plan' : '/api/finance/pnl/upload', form }, {
      onSuccess: (d) => {
        const r = d as { rows?: number; lines?: number; replaced?: number; from?: string; to?: string };
        toast.success(kind === 'PLAN'
          ? `Plan loaded: ${r.lines} lines${(r as { actualsThrough?: string }).actualsThrough ? `, actuals up to ${monthName((r as { actualsThrough: string }).actualsThrough)}` : ''}`
          : `${r.rows} ${kind === 'TALLY' ? 'vouchers' : 'transactions'} from ${dayName(r.from ?? null)} to ${dayName(r.to ?? null)}${r.replaced ? ` (replaced ${r.replaced} for those dates)` : ''}`);
        onClose();
      },
    });
  };

  return (
    <Modal title={title} onClose={onClose}
      footer={<><button className={BTN_GHOST} onClick={onClose}>Cancel</button><button className={BTN} disabled={!file || (kind === 'BANK' && !account.trim()) || act.isPending} onClick={send}>{act.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Upload</button></>}>
      <div className="space-y-4 text-sm text-gray-600 dark:text-violet-200/70">
        {kind === 'TALLY' && <p>In Tally: <b>Display → Day Book</b>, set the period (e.g. the last week, or from 1 April), then <b>Export → Excel</b>. Uploading again for the same dates replaces those vouchers, so corrections in Tally come through.</p>}
        {kind === 'BANK' && <p>Download the statement from net banking as <b>Excel or CSV</b> (not PDF). Upload one per account; the latest balance becomes that account&apos;s actual balance. Uploading the same dates again replaces them.</p>}
        {kind === 'PLAN' && <p>The cashflow workbook with <b>Income</b> and <b>Expenses</b> sheets. The monthly <b>Plan</b> columns become the plan; the <b>Actual</b> columns fill the months before Tally takes over (set with &quot;Actuals from Tally from&quot;). After this you can change any plan figure on the Income and Expenses views.</p>}
        {kind !== 'PLAN' && (
          <a href={kind === 'TALLY' ? PNL_FOLDERS.tally : PNL_FOLDERS.bank} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-brand hover:underline dark:text-violet-200">
            <FolderOpen className="h-4 w-4" />Open the {kind === 'TALLY' ? 'Tally Day Book' : 'Bank Statements'} folder on Drive<ExternalLink className="h-3 w-3" />
          </a>
        )}
        {kind === 'BANK' && (
          <Field label="Bank account" hint="Use the same name every week, e.g. HDFC Current">
            <input className={INPUT} list="pnl-accounts" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="HDFC Current" />
            <datalist id="pnl-accounts">{data.accounts.map((a) => <option key={a} value={a} />)}</datalist>
          </Field>
        )}
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className={cn(BTN_GHOST, 'w-full justify-start py-3')} onClick={() => fileRef.current?.click()}>
          <FileSpreadsheet className="h-4 w-4" />{file ? file.name : 'Choose an Excel or CSV file (up to 4 MB)'}
        </button>
      </div>
    </Modal>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-4 py-12 text-center text-sm text-gray-400">{text}</p>;
}
