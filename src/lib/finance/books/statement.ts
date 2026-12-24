/**
 * What a bank statement says about itself, beside its lines: which account it is, and the bank's own totals
 * (used to prove that every line was read). No database here.
 */
import { norm, round2, toNum, type Rows } from '../pnl/sheet';
import type { BankStatement } from '../pnl/bank';

const BANKS: [RegExp, string][] = [
  [/hdfc/, 'HDFC'], [/icici/, 'ICICI'], [/axis/, 'Axis'], [/state bank|\bsbi\b/, 'SBI'], [/kotak/, 'Kotak'], [/yes bank/, 'Yes Bank'],
  [/idfc/, 'IDFC First'], [/federal/, 'Federal'], [/canara/, 'Canara'], [/indusind/, 'IndusInd'], [/\brbl\b/, 'RBL'], [/bank of baroda/, 'Bank of Baroda'],
];

/** "HDFC ••0464" from the top of the statement, or null when the file does not say. */
export function accountOf(rows: Rows): string | null {
  let bank: string | null = null, last4: string | null = null;
  for (const row of rows.slice(0, 40)) {
    for (const cell of row ?? []) {
      if (typeof cell !== 'string') continue;
      const c = cell.toLowerCase();
      if (!bank) for (const [re, name] of BANKS) if (re.test(c)) { bank = name; break; }
      if (!last4) { const m = c.match(/(?:account|a\/c) ?(?:no|number)\.? ?:? ?([x*\d]{6,})/); if (m) last4 = m[1].slice(-4); }
    }
  }
  return last4 ? `${bank ?? 'Bank'} ••${last4}` : null;
}

export interface StatementCheck { opening: number; debits: number; credits: number; closing: number; ok: boolean }

/**
 * The bank's own summary (opening balance, total debits, total credits, closing balance), compared with what was read.
 * `ok` is false when a line was missed or misread. Null when the statement has no such summary.
 */
export function statementCheck(rows: Rows, s: BankStatement): StatementCheck | null {
  for (let r = 0; r < rows.length - 1; r++) {
    const cells = (rows[r] ?? []).map(norm);
    const o = cells.findIndex((c) => /^opening bal/.test(c)), d = cells.findIndex((c) => /^debits?$|^total debits?|^withdrawals?$/.test(c));
    const c = cells.findIndex((x) => /^credits?$|^total credits?|^deposits?$/.test(x)), cl = cells.findIndex((x) => /^closing bal/.test(x));
    if (o < 0 || d < 0 || c < 0 || cl < 0) continue;
    const next = rows[r + 1] ?? [];
    const opening = toNum(next[o]), debits = toNum(next[d]), credits = toNum(next[c]), closing = toNum(next[cl]);
    if (opening == null || debits == null || credits == null || closing == null) continue;
    // Compared as the net movement: a reversal the bank lists as a negative debit is read here as money in.
    const moved = round2(s.txns.reduce((n, t) => n + t.deposit - t.withdrawal, 0));
    const ok = Math.abs(moved - (credits - debits)) < 1 && Math.abs(opening + moved - closing) < 1 && (s.closing == null || Math.abs(s.closing - closing) < 1);
    return { opening, debits, credits, closing, ok };
  }
  return null;
}
