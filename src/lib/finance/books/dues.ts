/**
 * Payable against paid, one component at a time: PF, TDS on salaries, professional tax, anything else held back from
 * salaries, GST and TDS on vendors. No database here.
 *
 *  - Payable comes from the salary register where the register carries it (PF, salary TDS, PT, amounts held back).
 *    GST and vendor TDS are not in any uploaded file yet, so their payable is the figure from the filed return, typed in.
 *  - Paid comes from the bank statement. A month's dues are paid in the month after (PF by the 15th, TDS by the 7th,
 *    GST and PT by the 20th), so a month is matched to payments in the two months that follow it, the oldest month first.
 */
import { norm, round2 } from '../pnl/sheet';
import { shape, type PayLine } from './payroll';
import { dueKey } from './keys';

export type DueStatus = 'MATCHED' | 'SHORT' | 'OVER' | 'NOT_SEEN' | 'NOT_DUE' | 'PAID_ONLY' | 'VIA_PAYROLL' | 'HELD';
export interface DuePayment { date: string; amount: number; party: string; narration: string }
export interface DueRow {
  month: string; key: string;
  due: number | null; parts: [string, number][]; typedBy: string | null;
  paid: number; payments: DuePayment[]; gap: number | null; status: DueStatus;
}
export interface DueComponent {
  key: string; name: string; how: string; source: 'REGISTER' | 'TYPED'; bank: boolean;
  rows: DueRow[]; earlier: DuePayment[]; due: number; paid: number; open: number;
}
export interface BankLike { date: string; seq: number; narration: string; withdrawal: number; category: string; party: string }
export interface TypedDue { component: string; month: string; amount: number; byName: string }

/** Rupees either way that still count as paid in full (challans are rounded to the rupee). */
export const TOLERANCE = 10;

const nextMonth = (m: string, n = 1) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const sum = (ps: { amount: number }[]) => round2(ps.reduce((n, p) => n + p.amount, 0));

/** What the EPFO adds to the two PF shares: 0.5% administration (₹500 at least) and 0.5% insurance, on PF wages. */
export function epfoCharges(employerPf: number): number {
  if (employerPf <= 0) return 0;
  const wages = employerPf / 0.12;
  return Math.round(Math.max(500, wages * 0.005) + wages * 0.005);
}

function fromRegister(lines: PayLine[]) {
  let pfEe = 0, pfEr = 0, tds = 0, pt = 0;
  const held = new Map<string, number>();
  for (const l of lines) {
    const s = shape(l);
    pfEe += s.pf; pfEr += s.employerPf; tds += s.tds; pt += s.pt;
    for (const [label, v] of l.deductions) {
      if (/^v?pf|provident|tds|income tax|^pt$|professional/.test(norm(label))) continue;
      held.set(label.trim(), (held.get(label.trim()) ?? 0) + v);
    }
  }
  return { pfEe: round2(pfEe), pfEr: round2(pfEr), tds: round2(tds), pt: round2(pt), held };
}

/**
 * @param registers salary lines by month (yyyy-MM)
 * @param lines     every bank line, with its category
 * @param months    the months to show, in order
 * @param today     yyyy-MM-dd, to tell "not paid" from "not due yet"
 */
export function dues(registers: Record<string, PayLine[]>, lines: BankLike[], months: string[], typed: TypedDue[], today: string): DueComponent[] {
  const thisMonth = today.slice(0, 7);
  const shown = months.filter((m) => m <= thisMonth);
  const reg = new Map(shown.filter((m) => registers[m]?.length).map((m) => [m, fromRegister(registers[m])]));
  const typedFor = (c: string, m: string) => typed.find((t) => t.component === c && t.month === m) ?? null;

  /** One component whose payments show in the bank under one category. */
  const banked = (key: string, name: string, how: string, category: string, source: 'REGISTER' | 'TYPED', dueOf: (m: string) => { due: number; parts: [string, number][]; typedBy: string | null } | null): DueComponent => {
    const pays = lines.filter((l) => l.category === category && l.withdrawal > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq))
      .map((l) => ({ date: l.date, amount: l.withdrawal, party: l.party, narration: l.narration, used: false }));
    const inMonth = (m: string) => pays.filter((p) => !p.used && p.date.slice(0, 7) === m);
    const rows: DueRow[] = [];
    for (const month of shown) {
      const d = dueOf(month);
      const m1 = nextMonth(month), m2 = nextMonth(month, 2);
      let got: typeof pays = [];
      if (d && d.due > 0) {
        const exact = [...inMonth(m1), ...inMonth(m2)].find((p) => Math.abs(p.amount - d.due) <= TOLERANCE);
        got = exact ? [exact] : inMonth(m1).length ? inMonth(m1) : inMonth(m2);
      } else got = inMonth(m1);
      got.forEach((p) => { p.used = true; });
      const paid = sum(got);
      const due = d ? d.due : null;
      const gap = due == null ? null : round2(paid - due);
      const status: DueStatus = due == null ? 'PAID_ONLY'
        : due === 0 && paid === 0 ? 'MATCHED'
        : Math.abs(gap as number) <= TOLERANCE ? 'MATCHED'
        : paid === 0 ? (`${m1}-20` >= today ? 'NOT_DUE' : 'NOT_SEEN')
        : paid < due ? 'SHORT' : 'OVER';
      if (due == null && paid === 0) continue;
      rows.push({ month, key: dueKey(key, month), due, parts: d?.parts ?? [], typedBy: d?.typedBy ?? null, paid, payments: got.map(({ used: _u, ...p }) => p), gap, status });
    }
    const first = shown[0], last = shown[shown.length - 1];
    const earlier = first ? pays.filter((p) => !p.used && p.date.slice(0, 7) >= first && p.date.slice(0, 7) <= nextMonth(last, 2)).map(({ used: _u, ...p }) => p) : [];
    const known = rows.filter((r) => r.due != null);
    return {
      key, name, how, source, bank: true, rows, earlier,
      due: round2(known.reduce((n, r) => n + (r.due as number), 0)), paid: round2(known.reduce((n, r) => n + r.paid, 0)),
      open: rows.filter((r) => ['SHORT', 'OVER', 'NOT_SEEN'].includes(r.status)).length,
    };
  };

  const out: DueComponent[] = [];

  out.push(banked('PF', 'Provident fund (EPFO)',
    'Payable = employee share + employer share from the salary register, plus the EPFO’s own charges (1% of PF wages, worked out here). Paid = the EPFO payment in the bank the month after.',
    'PF (EPFO)', 'REGISTER', (m) => {
      const r = reg.get(m); if (!r) return null;
      const charges = epfoCharges(r.pfEr);
      return { due: round2(r.pfEe + r.pfEr + charges), parts: [['Employee share', r.pfEe], ['Employer share', r.pfEr], ['EPFO charges (worked out)', charges]], typedBy: null };
    }));

  out.push({
    key: 'TDS_SALARY', name: 'TDS on salaries', source: 'REGISTER', bank: false, earlier: [],
    how: 'Payable = the TDS column of the salary register. It does not leave the bank as its own payment: it is inside the transfer to Razorpay, which deposits it. The proof is the challan in Razorpay Payroll, so the bank cannot confirm it here.',
    rows: shown.flatMap((month) => { const r = reg.get(month); return r ? [{ month, key: dueKey('TDS_SALARY', month), due: r.tds, parts: [], typedBy: null, paid: 0, payments: [], gap: null, status: 'VIA_PAYROLL' as DueStatus }] : []; }),
    due: round2([...reg.values()].reduce((n, r) => n + r.tds, 0)), paid: 0, open: 0,
  });

  out.push(banked('PT', 'Professional tax',
    'Payable = the PT column of the salary register. Paid = the payment to the Karnataka government in the bank, in the two months after.',
    'Professional tax', 'REGISTER', (m) => { const r = reg.get(m); return r ? { due: r.pt, parts: [], typedBy: null } : null; }));

  const labels = [...new Set([...reg.values()].flatMap((r) => [...r.held.keys()]))].sort();
  for (const label of labels) {
    const rows = shown.flatMap((month) => { const v = reg.get(month)?.held.get(label); return v ? [{ month, key: dueKey(`HELD_${label}`, month), due: round2(v), parts: [], typedBy: null, paid: 0, payments: [], gap: null, status: 'HELD' as DueStatus }] : []; });
    out.push({ key: `HELD_${label}`, name: `${label} held back from salaries`, source: 'REGISTER', bank: false, earlier: [], rows,
      how: `Taken off salaries under "${label}" in the register. It stays with the company until it is paid out, so there is no payment to match it to.`,
      due: round2(rows.reduce((n, r) => n + (r.due as number), 0)), paid: 0, open: 0 });
  }

  const typedDue = (c: string) => (m: string) => { const t = typedFor(c, m); return t ? { due: t.amount, parts: [] as [string, number][], typedBy: t.byName } : null; };
  out.push(banked('GST', 'GST',
    'Paid = the GST payment in the bank the month after. Payable is not in any uploaded file: type in the tax payable in cash from that month’s GSTR-3B and the two are compared.',
    'GST', 'TYPED', typedDue('GST')));
  out.push(banked('TDS_OTHER', 'TDS on vendors, rent and professionals',
    'Paid = the income-tax (CBDT) challans in the bank the month after. Payable is not in any uploaded file: type in the month’s TDS deducted from the TDS working and the two are compared.',
    'TDS & income tax', 'TYPED', typedDue('TDS_OTHER')));
  return out;
}

