/**
 * Reads the plan figures from the cashflow workbook (Backbone_Cashflow_FY27…xlsx): the "Income" sheet (one row per client,
 * grouped under "► E-Commerce Management" etc.) and the "Expenses" sheet (one row per cost, grouped by category).
 * Each month has a "Plan" column; only those are taken. Actuals come from Tally uploads instead.
 */
import { findHeader, norm, round2, toMonth, toNum, type Rows } from './sheet';

export interface PlanLine {
  kind: 'INCOME' | 'EXPENSE';
  group: string;
  name: string;
  kam: string | null;
  gstRate: number; // 0.18
  tdsRate: number; // 0.10
  plan: Record<string, number>; // yyyy-MM → rupees (base, before GST)
  actual: Record<string, number>; // the workbook's own Actual column, used for months before Tally takes over
  sortOrder: number;
}

const rate = (v: unknown) => { const n = toNum(v); if (n == null) return 0; return n > 1 ? n / 100 : n; };
const text = (v: unknown) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const isTotal = (s: string) => /^(sub ?-?total|grand total|total|legend)/i.test(s);

/** Month columns: the heading row with month labels, and the "Plan" and "Actual" columns under each. */
function monthColumns(rows: Rows, from: number): { row: number; cols: [string, number, number][] } | null {
  for (let r = from; r < Math.min(rows.length, from + 15); r++) {
    const sub = rows[r + 1] ?? [];
    const subHasPlan = sub.some((c) => /plan|budget/.test(norm(c)));
    // A heading is text like "Apr-26"; a date-formatted number only counts when "Plan" sits under the headings.
    const labels = (rows[r] ?? []).map((c, i) => [typeof c === 'string' || subHasPlan ? toMonth(c) : null, i] as const).filter(([m]) => m) as [string, number][];
    if (labels.length < 2) continue;
    const cols = labels.map(([m, i], k): [string, number, number] => {
      const end = k + 1 < labels.length ? labels[k + 1][1] : i + 3;
      let plan = -1, actual = -1;
      for (let j = i; j < end; j++) {
        const h = norm(sub[j]);
        // The first Plan and Actual under the month: the year-total columns after March ("Ann Plan") are not March.
        if (/plan|budget/.test(h)) { if (plan < 0) plan = j; }
        else if (actual < 0 && /^actual/.test(h)) actual = j;
      }
      return [m, plan < 0 ? i : plan, actual];
    });
    return { row: r, cols };
  }
  return null;
}

function readSheet(rows: Rows, kind: 'INCOME' | 'EXPENSE', order: { n: number }): PlanLine[] {
  const h = kind === 'INCOME'
    ? findHeader(rows, { name: (c) => /client/.test(c), gst: (c) => /gst/.test(c) })
    : findHeader(rows, { name: (c) => /vendor|description/.test(c), gst: (c) => /gst/.test(c) });
  if (!h) return [];
  const head = (rows[h.row] ?? []).map(norm);
  const at = (re: RegExp, not?: RegExp) => head.findIndex((c) => re.test(c) && !(not && not.test(c)));
  const kamCol = at(/\bkam\b/);
  const catCol = at(/category/);
  const gstCol = at(/gst/);
  const tdsCol = at(/tds.*(%|rate)/);
  const months = monthColumns(rows, h.row);
  if (!months) return [];

  const out: PlanLine[] = [];
  let group = kind === 'INCOME' ? 'Income' : 'Expenses';
  for (let r = Math.max(h.row, months.row) + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const first = text(row[0]);
    if (first.includes('►')) { group = first.replace(/►/g, '').trim() || group; continue; }
    if (isTotal(first)) continue;
    const name = text(row[h.col.name]);
    if (!name || isTotal(name) || name.toLowerCase() === 'none') continue;
    const plan: Record<string, number> = {}, actual: Record<string, number> = {};
    for (const [m, c, a] of months.cols) {
      const v = toNum(row[c]); if (v) plan[m] = round2(v);
      const w = a >= 0 ? toNum(row[a]) : null; if (w) actual[m] = round2(w);
    }
    out.push({
      kind, name,
      group: kind === 'EXPENSE' && catCol >= 0 && text(row[catCol]) ? text(row[catCol]) : group,
      kam: kamCol >= 0 ? text(row[kamCol]) || null : null,
      gstRate: gstCol >= 0 ? rate(row[gstCol]) : 0,
      tdsRate: tdsCol >= 0 ? rate(row[tdsCol]) : 0,
      plan, actual, sortOrder: order.n++,
    });
  }
  return out;
}

/** All plan lines in the workbook, and the April it starts in. */
export function readPlanWorkbook(sheets: { name: string; rows: Rows }[]): { fy: number; lines: PlanLine[] } {
  const income = sheets.find((s) => /^income/i.test(s.name.trim()));
  const expenses = sheets.find((s) => /^expense/i.test(s.name.trim()));
  if (!income && !expenses) throw new Error('No "Income" or "Expenses" sheet was found in this workbook.');
  const order = { n: 0 };
  const lines = [...(income ? readSheet(income.rows, 'INCOME', order) : []), ...(expenses ? readSheet(expenses.rows, 'EXPENSE', order) : [])];
  if (!lines.length) throw new Error('No plan rows were found. The sheets need a client / vendor column and month columns with "Plan" under them.');
  const first = lines.flatMap((l) => Object.keys(l.plan)).sort()[0];
  if (!first) throw new Error('The plan rows have no monthly figures.');
  const y = Number(first.slice(0, 4)), m = Number(first.slice(5, 7));
  return { fy: m >= 4 ? y : y - 1, lines };
}
