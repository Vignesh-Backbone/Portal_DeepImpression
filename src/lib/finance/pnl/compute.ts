/**
 * P&L and cashflow maths: plan lines + Tally vouchers + bank transactions → the numbers the page shows. No database here.
 *
 * Rules (explained on the page too):
 *  - Income actual = Sales vouchers − Credit Notes for the ledgers mapped to a client line, before GST (amount ÷ (1 + GST rate)).
 *  - Expense actual = Purchase bills (before GST) + Journals + Payments for the ledgers mapped to an expense line, less Debit Notes.
 *    A Payment to a party that also has Purchase bills is treated as paying those bills, so it is not counted twice.
 *  - Receivables = Sales − Credit Notes − Receipts, per party, over the uploaded Day Books.
 *  - Bank balance = the balance on the latest transaction of each account's latest statement.
 *  - Months before `tallyFrom` take their actuals from the workbook (line.manual) instead of Tally.
 *  - GST and TDS per month = each line's amount (before GST) × that line's GST % and TDS %.
 */
import { key, round2 } from './sheet';
import type { VchKind } from './daybook';

export interface LineLike { id: string; kind: string; group: string; name: string; gstRate: number; tdsRate: number; aliases: string[]; plan: Record<string, number>; manual?: Record<string, number> }
export interface VoucherLike { date: string; kind: string; party: string; amount: number }
export interface BankLike { account: string; date: string; seq: number; withdrawal: number; deposit: number; balance: number | null }

export interface LineResult { id: string; plan: Record<string, number>; actual: Record<string, number>; planTotal: number; actualTotal: number }
export interface Unmapped { ledger: string; side: 'INCOME' | 'EXPENSE'; count: number; total: number; last: string }
export interface Receivable { party: string; lineId: string | null; invoiced: number; received: number; outstanding: number; lastInvoice: string | null; lastReceipt: string | null }
/** GST and TDS worked out from each line's rates: GST we charge clients and pay on bills, TDS clients hold back and TDS we hold back from vendors. */
export interface Taxes { gstCharged: number; tdsByClients: number; gstOnBills: number; tdsOnVendors: number }
export interface MonthTotals { month: string; incomePlan: number; incomeActual: number | null; expensePlan: number; expenseActual: number | null; taxPlan: Taxes; taxActual: Taxes | null; receipts: number | null; payments: number | null; bankIn: number | null; bankOut: number | null }
export interface AccountBalance { account: string; balance: number | null; asOf: string; monthIn: number; monthOut: number }

const INCOME_KINDS: VchKind[] = ['SALES', 'CREDIT_NOTE'];
const EXPENSE_KINDS: VchKind[] = ['PURCHASE', 'DEBIT_NOTE', 'JOURNAL', 'PAYMENT'];

export function computePnl(input: { months: string[]; lines: LineLike[]; vouchers: VoucherLike[]; bank: BankLike[]; ignored?: string[]; tallyFrom?: string | null }) {
  const { months, lines, vouchers, bank } = input;
  const from = input.tallyFrom ?? null;
  const fromWorkbook = (m: string) => !!from && m < from;
  const inFy = new Set(months);
  const ignored = new Set((input.ignored ?? []).map(key));

  // Which line a ledger belongs to: its aliases, or the line's own name.
  const byLedger = new Map<string, LineLike>();
  for (const l of lines) for (const a of [l.name, ...l.aliases]) { const k = key(a); if (k && !byLedger.has(k)) byLedger.set(k, l); }

  const billedParties = new Set(vouchers.filter((v) => v.kind === 'PURCHASE').map((v) => key(v.party)));
  const covered = new Set(vouchers.map((v) => v.date.slice(0, 7)));
  const actualKnown = (m: string) => fromWorkbook(m) || (covered.has(m) && !fromWorkbook(m));
  const bankCovered = new Set(bank.map((b) => b.date.slice(0, 7)));

  const actual = new Map<string, Record<string, number>>(lines.map((l) => [l.id, Object.fromEntries(Object.entries(l.manual ?? {}).filter(([m]) => fromWorkbook(m)))]));
  const unmapped = new Map<string, Unmapped>();
  const add = (rec: Record<string, number>, m: string, n: number) => { rec[m] = round2((rec[m] ?? 0) + n); };

  for (const v of vouchers) {
    const m = v.date.slice(0, 7);
    if (fromWorkbook(m)) continue; // the workbook already has this month
    const kind = v.kind as VchKind;
    const isIncome = INCOME_KINDS.includes(kind);
    const isExpense = EXPENSE_KINDS.includes(kind);
    if (!isIncome && !isExpense) continue;
    if (kind === 'PAYMENT' && billedParties.has(key(v.party))) continue; // settles a bill already counted
    const k = key(v.party);
    if (ignored.has(k)) continue;
    const line = byLedger.get(k);
    const wantKind = isIncome ? 'INCOME' : 'EXPENSE';
    if (!line || line.kind !== wantKind) {
      const u = unmapped.get(k + wantKind) ?? { ledger: v.party, side: wantKind, count: 0, total: 0, last: v.date };
      u.count++; u.total = round2(u.total + v.amount); if (v.date > u.last) u.last = v.date;
      unmapped.set(k + wantKind, u);
      continue;
    }
    if (!inFy.has(m)) continue;
    const sign = kind === 'CREDIT_NOTE' || kind === 'DEBIT_NOTE' ? -1 : 1;
    const base = kind === 'SALES' || kind === 'CREDIT_NOTE' || kind === 'PURCHASE' || kind === 'DEBIT_NOTE' ? v.amount / (1 + (line.gstRate || 0)) : v.amount;
    add(actual.get(line.id)!, m, sign * base);
  }

  const lineResults: LineResult[] = lines.map((l) => {
    const a = actual.get(l.id)!;
    const sum = (r: Record<string, number>) => round2(months.reduce((n, m) => n + (r[m] ?? 0), 0));
    return { id: l.id, plan: l.plan, actual: a, planTotal: sum(l.plan), actualTotal: sum(a) };
  });

  // Receivables per party, all uploaded time (a Day Book does not carry opening balances).
  const recv = new Map<string, Receivable>();
  for (const v of vouchers) {
    if (v.kind !== 'SALES' && v.kind !== 'CREDIT_NOTE' && v.kind !== 'RECEIPT') continue;
    const k = key(v.party);
    if (ignored.has(k)) continue;
    const r = recv.get(k) ?? { party: v.party, lineId: byLedger.get(k)?.id ?? null, invoiced: 0, received: 0, outstanding: 0, lastInvoice: null, lastReceipt: null };
    if (v.kind === 'SALES') { r.invoiced += v.amount; if (!r.lastInvoice || v.date > r.lastInvoice) r.lastInvoice = v.date; }
    if (v.kind === 'CREDIT_NOTE') r.invoiced -= v.amount;
    if (v.kind === 'RECEIPT') { r.received += v.amount; if (!r.lastReceipt || v.date > r.lastReceipt) r.lastReceipt = v.date; }
    recv.set(k, r);
  }
  const receivables = [...recv.values()]
    .map((r) => ({ ...r, invoiced: round2(r.invoiced), received: round2(r.received), outstanding: round2(r.invoiced - r.received) }))
    .filter((r) => r.invoiced > 0)
    .sort((a, b) => b.outstanding - a.outstanding);

  const kindLines = (k: string) => lineResults.filter((_, i) => lines[i].kind === k);
  const total = (rs: LineResult[], m: string, f: 'plan' | 'actual') => round2(rs.reduce((n, r) => n + (r[f][m] ?? 0), 0));
  const taxes = (m: string, f: 'plan' | 'actual'): Taxes => {
    const t = { gstCharged: 0, tdsByClients: 0, gstOnBills: 0, tdsOnVendors: 0 };
    lines.forEach((l, i) => {
      const base = lineResults[i][f][m] ?? 0;
      if (!base) return;
      if (l.kind === 'INCOME') { t.gstCharged += base * (l.gstRate || 0); t.tdsByClients += base * (l.tdsRate || 0); }
      else { t.gstOnBills += base * (l.gstRate || 0); t.tdsOnVendors += base * (l.tdsRate || 0); }
    });
    return { gstCharged: round2(t.gstCharged), tdsByClients: round2(t.tdsByClients), gstOnBills: round2(t.gstOnBills), tdsOnVendors: round2(t.tdsOnVendors) };
  };
  const monthly: MonthTotals[] = months.map((m) => {
    const vs = vouchers.filter((v) => v.date.startsWith(m));
    const bs = bank.filter((b) => b.date.startsWith(m));
    return {
      month: m,
      incomePlan: total(kindLines('INCOME'), m, 'plan'),
      incomeActual: actualKnown(m) ? total(kindLines('INCOME'), m, 'actual') : null,
      expensePlan: total(kindLines('EXPENSE'), m, 'plan'),
      expenseActual: actualKnown(m) ? total(kindLines('EXPENSE'), m, 'actual') : null,
      taxPlan: taxes(m, 'plan'),
      taxActual: actualKnown(m) ? taxes(m, 'actual') : null,
      receipts: covered.has(m) ? round2(vs.filter((v) => v.kind === 'RECEIPT').reduce((n, v) => n + v.amount, 0)) : null,
      payments: covered.has(m) ? round2(vs.filter((v) => v.kind === 'PAYMENT').reduce((n, v) => n + v.amount, 0)) : null,
      bankIn: bankCovered.has(m) ? round2(bs.reduce((n, b) => n + b.deposit, 0)) : null,
      bankOut: bankCovered.has(m) ? round2(bs.reduce((n, b) => n + b.withdrawal, 0)) : null,
    };
  });

  // Latest balance per account, and money in / out in that account's latest month.
  const accounts = new Map<string, BankLike[]>();
  for (const b of bank) accounts.set(b.account, [...(accounts.get(b.account) ?? []), b]);
  const balances: AccountBalance[] = [...accounts.entries()].map(([account, txns]) => {
    const sorted = [...txns].sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date < b.date ? -1 : 1));
    const last = sorted[sorted.length - 1];
    const withBal = [...sorted].reverse().find((t) => t.balance != null);
    const lm = last.date.slice(0, 7);
    const inMonth = sorted.filter((t) => t.date.startsWith(lm));
    return { account, balance: withBal?.balance ?? null, asOf: last.date, monthIn: round2(inMonth.reduce((n, t) => n + t.deposit, 0)), monthOut: round2(inMonth.reduce((n, t) => n + t.withdrawal, 0)) };
  }).sort((a, b) => a.account.localeCompare(b.account));

  return {
    lines: lineResults,
    monthly,
    receivables,
    unmapped: [...unmapped.values()].sort((a, b) => b.total - a.total),
    balances,
    bankTotal: round2(balances.reduce((n, b) => n + (b.balance ?? 0), 0)),
    actualSource: months.map((m) => (fromWorkbook(m) ? 'WORKBOOK' : 'TALLY')),
    tallyThrough: vouchers.length ? vouchers.reduce((m, v) => (v.date > m ? v.date : m), '') : null,
  };
}
export type PnlResult = ReturnType<typeof computePnl>;
