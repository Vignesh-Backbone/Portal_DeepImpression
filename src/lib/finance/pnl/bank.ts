/**
 * Reads a bank statement downloaded as Excel or CSV (HDFC, ICICI, Axis, SBI, Kotak and most others).
 * Looks for a date, a narration, withdrawal / deposit (or one amount with Dr/Cr) and a balance column.
 */
import { findHeader, norm, round2, toDay, toNum, type Rows } from './sheet';

export interface BankTxnRow { date: string; narration: string; ref: string | null; withdrawal: number; deposit: number; balance: number | null; seq: number }
export interface BankStatement { txns: BankTxnRow[]; from: string; to: string; closing: number | null }

const isDate = (c: string) => /\bdate\b/.test(c) && !/value/.test(c);
const isNarration = (c: string) => /narration|description|particulars|remarks|details/.test(c);
const isBalance = (c: string) => /balance/.test(c);

export function parseBankStatement(rows: Rows): BankStatement {
  const h = findHeader(rows, { date: isDate, narration: isNarration, balance: isBalance }, 60);
  if (!h) throw new Error('This does not look like a bank statement: no date, narration and balance columns were found. Download the statement as Excel or CSV from net banking.');

  const head = (rows[h.row] ?? []).map(norm);
  const find = (re: RegExp) => head.findIndex((c) => re.test(c));
  const wd = find(/withdraw|^debit|\bdebit amount|^dr\b|\bdr amount/);
  const dp = find(/deposit|^credit|\bcredit amount|^cr\b|\bcr amount/);
  const amt = find(/^(transaction )?amount/);
  const drcr = find(/^(dr ?cr|cr ?dr|type|debit ?credit)$/);
  const ref = find(/ref|chq|cheque/);
  if ((wd < 0 || dp < 0) && (amt < 0 || drcr < 0)) throw new Error('The statement has no withdrawal and deposit columns (or an amount with Dr/Cr). Try the Excel download instead of PDF-to-Excel.');

  const txns: BankTxnRow[] = [];
  for (let r = h.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const date = toDay(row[h.col.date]);
    if (!date) continue;
    let w = 0, d = 0;
    if (wd >= 0 && dp >= 0) {
      // A minus sign means the opposite: banks show a reversed card charge as a negative withdrawal, which is money back.
      const rw = toNum(row[wd]) ?? 0, rd = toNum(row[dp]) ?? 0;
      w = Math.max(rw, 0) + Math.max(-rd, 0); d = Math.max(rd, 0) + Math.max(-rw, 0);
    }
    else {
      const a = Math.abs(toNum(row[amt]) ?? 0);
      if (/^d/i.test(String(row[drcr] ?? '').trim())) w = a; else d = a;
    }
    if (!w && !d) continue;
    txns.push({
      date, narration: String(row[h.col.narration] ?? '').replace(/\s+/g, ' ').trim(),
      ref: ref >= 0 && row[ref] != null && String(row[ref]).trim() ? String(row[ref]).trim() : null,
      withdrawal: round2(w), deposit: round2(d), balance: toNum(row[h.col.balance]), seq: 0,
    });
  }
  if (!txns.length) throw new Error('No transactions were found in this statement.');
  // Some banks list newest first: put them in date order, keeping the bank's order within a day.
  if (txns[0].date > txns[txns.length - 1].date) txns.reverse();
  txns.forEach((t, i) => { t.seq = i; });
  const last = txns[txns.length - 1];
  return { txns, from: txns[0].date, to: last.date, closing: last.balance };
}
