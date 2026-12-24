/**
 * Reads a monthly salary register downloaded from Razorpay Payroll (CSV or Excel). No database here.
 *
 * The register's columns change from month to month (overtime, leave encashment, loss of pay, reimbursements), so the
 * reader goes by position, not by a fixed list:
 *   Employee ID · Name · Working Days · [what was earned] · Gross Salary · [taken off (−) or paid on top (+)] · Net Pay · [paid by the company]
 * The file itself does not say which month it is for; that comes from the file name ("…salary_register-2026-07-01.csv").
 */
import { norm, round2, toNum, type Rows } from '../pnl/sheet';

export type Pair = [string, number];
export interface PayLine {
  code: string; name: string; days: number | null;
  earnings: Pair[]; deductions: Pair[]; extras: Pair[]; employer: Pair[];
  gross: number; net: number;
}
export interface SalaryRegister { lines: PayLine[]; problems: string[] }

const isCode = (c: string) => /^(employee|emp) ?(id|code|no)$/.test(c);
const isName = (c: string) => c === 'name' || c === 'employee name';
const isGross = (c: string) => /^gross( salary| pay| earnings)?$/.test(c);
const isNet = (c: string) => /^net ?(pay|salary)$/.test(c);

/** True when these rows are a salary register (used to tell the three kinds of upload apart). */
export function looksLikeRegister(rows: Rows): boolean {
  return headerOf(rows) != null;
}

function headerOf(rows: Rows) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] ?? []).map(norm);
    const code = cells.findIndex(isCode), name = cells.findIndex(isName), gross = cells.findIndex(isGross), net = cells.findIndex(isNet);
    if (code >= 0 && name >= 0 && gross > name && net > gross) return { row: r, code, name, gross, net, days: cells.findIndex((c) => /^(working|paid|payable) days$/.test(c)) };
  }
  return null;
}

export function parseSalaryRegister(rows: Rows): SalaryRegister {
  const h = headerOf(rows);
  if (!h) throw new Error('This does not look like a salary register: no "Employee ID", "Name", "Gross Salary" and "Net Pay" columns were found. Download the Salary Register from Razorpay Payroll and upload that file.');
  const label = (i: number) => String(rows[h.row][i] ?? '').replace(/\s+/g, ' ').trim();
  const first = Math.max(h.code, h.name, h.days) + 1;
  const width = (rows[h.row] ?? []).length;

  const lines: PayLine[] = [];
  const problems: string[] = [];
  for (let r = h.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const code = String(row[h.code] ?? '').trim(), name = String(row[h.name] ?? '').replace(/\s+/g, ' ').trim();
    if (!name || /^(grand )?total/i.test(name) || /^(grand )?total/i.test(code)) continue;
    const gross = toNum(row[h.gross]), net = toNum(row[h.net]);
    if (gross == null || net == null) continue;

    const earnings: Pair[] = [], deductions: Pair[] = [], extras: Pair[] = [], employer: Pair[] = [];
    for (let i = first; i < h.gross; i++) { const v = toNum(row[i]) ?? 0; if (v) earnings.push([label(i), round2(v)]); }
    for (let i = h.gross + 1; i < h.net; i++) { const v = toNum(row[i]) ?? 0; if (v < 0) deductions.push([label(i), round2(-v)]); else if (v > 0) extras.push([label(i), round2(v)]); }
    for (let i = h.net + 1; i < width; i++) { const v = toNum(row[i]) ?? 0; if (v) employer.push([label(i), round2(Math.abs(v))]); }

    const sum = (ps: Pair[]) => ps.reduce((n, p) => n + p[1], 0);
    if (Math.abs(sum(earnings) - gross) > 1) problems.push(`${name}: the earnings add up to ${round2(sum(earnings))}, but Gross Salary says ${gross}.`);
    if (Math.abs(gross - sum(deductions) + sum(extras) - net) > 1) problems.push(`${name}: gross less deductions comes to ${round2(gross - sum(deductions) + sum(extras))}, but Net Pay says ${net}.`);
    lines.push({ code: code || name, name, days: h.days >= 0 ? toNum(row[h.days]) : null, earnings, deductions, extras, employer, gross: round2(gross), net: round2(net) });
  }
  if (!lines.length) throw new Error('No employees were found in this salary register.');
  return { lines, problems };
}

/** "…salary_register-2026-07-01 (3).csv" → "2026-07". Null when the name does not carry a month. */
export function monthFromFileName(name: string): string | null {
  const m = name.match(/(20\d{2})[-_.](0[1-9]|1[0-2])(?:[-_.]\d{2})?(?!\d)/);
  return m ? `${m[1]}-${m[2]}` : null;
}

const pick = (ps: Pair[], re: RegExp) => ps.filter((p) => re.test(norm(p[0]))).reduce((n, p) => n + p[1], 0);
const total = (ps: Pair[]) => ps.reduce((n, p) => n + p[1], 0);

/** The usual columns for one person, whatever the register called them. */
export function shape(l: PayLine) {
  const pf = pick(l.deductions, /^v?pf|provident/), tds = pick(l.deductions, /tds|income tax/), pt = pick(l.deductions, /^pt$|professional/);
  return {
    pf: round2(pf), tds: round2(tds), pt: round2(pt),
    otherDeductions: round2(total(l.deductions) - pf - tds - pt),
    onTop: round2(total(l.extras)),
    employerPf: round2(total(l.employer)),
  };
}

export interface MonthTotals { month: string; people: number; gross: number; net: number; pf: number; tds: number; pt: number; otherDeductions: number; extras: number; employerPf: number; cost: number }

/** One month's register added up. Cost to the company = gross + what it pays on top (employer PF, reimbursements). */
export function monthTotals(month: string, lines: PayLine[]): MonthTotals {
  const t = { month, people: lines.length, gross: 0, net: 0, pf: 0, tds: 0, pt: 0, otherDeductions: 0, extras: 0, employerPf: 0, cost: 0 };
  for (const l of lines) {
    const s = shape(l);
    t.gross += l.gross; t.net += l.net; t.pf += s.pf; t.tds += s.tds; t.pt += s.pt; t.otherDeductions += s.otherDeductions; t.extras += s.onTop; t.employerPf += s.employerPf;
  }
  t.cost = t.gross + t.employerPf + t.extras;
  for (const k of ['gross', 'net', 'pf', 'tds', 'pt', 'otherDeductions', 'extras', 'employerPf', 'cost'] as const) t[k] = round2(t[k]);
  return t;
}
