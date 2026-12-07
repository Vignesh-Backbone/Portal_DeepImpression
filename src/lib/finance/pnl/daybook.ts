/**
 * Reads a Tally Day Book exported to Excel (Display → Day Book → Export, condensed).
 * Columns looked for: Date · Particulars · Vch Type · Vch No. · Debit · Credit. A blank date means "same as the row above".
 * Only voucher rows are kept (rows with a voucher type); totals, narration and detail lines are skipped.
 */
import { findHeader, norm, round2, toDay, toNum, type Rows } from './sheet';

export type VchKind = 'SALES' | 'CREDIT_NOTE' | 'RECEIPT' | 'PAYMENT' | 'PURCHASE' | 'DEBIT_NOTE' | 'JOURNAL' | 'CONTRA' | 'OTHER';

export interface Voucher {
  date: string;     // yyyy-MM-dd
  vchType: string;  // as written in Tally ("Sales GST", "Receipt"…)
  kind: VchKind;
  vchNo: string | null;
  party: string;    // the Particulars ledger
  amount: number;   // the debit or credit amount, always positive
  side: 'DR' | 'CR';
}

/** What a voucher type means, from its name (Tally lets people rename types, so we go by the words in it). */
export function kindOf(vchType: string): VchKind {
  const t = norm(vchType);
  if (/credit note|sales return/.test(t)) return 'CREDIT_NOTE';
  if (/debit note|purchase return/.test(t)) return 'DEBIT_NOTE';
  if (/purchase/.test(t)) return 'PURCHASE';
  if (/sales|invoice/.test(t)) return 'SALES';
  if (/receipt/.test(t)) return 'RECEIPT';
  if (/payment/.test(t)) return 'PAYMENT';
  if (/contra/.test(t)) return 'CONTRA';
  if (/journal/.test(t)) return 'JOURNAL';
  return 'OTHER';
}

export interface DayBook { vouchers: Voucher[]; from: string; to: string; skipped: number }

export function parseDayBook(rows: Rows): DayBook {
  const h = findHeader(rows, {
    date: (c) => c === 'date',
    party: (c) => c === 'particulars' || c === 'particular',
    type: (c) => /^(vch|voucher) ?type$/.test(c),
  });
  if (!h) throw new Error('This does not look like a Tally Day Book: no "Date", "Particulars" and "Vch Type" columns were found. Export the Day Book from Tally to Excel and upload that file.');

  // Debit / Credit may sit on the header row or the row under it.
  let debit = -1, credit = -1, no = -1, start = h.row + 1;
  for (const r of [h.row, h.row + 1]) {
    (rows[r] ?? []).forEach((c, i) => {
      const n = norm(c);
      if (debit < 0 && /^debit|^dr\b/.test(n)) debit = i;
      if (credit < 0 && /^credit|^cr\b/.test(n)) credit = i;
      if (no < 0 && /^(vch|voucher) ?no/.test(n)) no = i;
    });
    if (debit >= 0 && credit >= 0) { start = r + 1; break; }
  }
  if (debit < 0 || credit < 0) throw new Error('The Day Book has no "Debit" and "Credit" amount columns. Export it from Tally in the condensed format with amounts.');

  const vouchers: Voucher[] = [];
  let skipped = 0;
  let day: string | null = null;
  for (let r = start; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const d = toDay(row[h.col.date]);
    if (d) day = d;
    const vchType = String(row[h.col.type] ?? '').trim();
    const party = String(row[h.col.party] ?? '').trim();
    if (!vchType) { if (party && /^(grand )?total/i.test(party)) break; continue; }
    const dr = toNum(row[debit]) ?? 0, cr = toNum(row[credit]) ?? 0;
    if (!day || (!dr && !cr) || /\(cancelled\)/i.test(party)) { skipped++; continue; }
    vouchers.push({
      date: day, vchType, kind: kindOf(vchType),
      vchNo: no >= 0 && row[no] != null ? String(row[no]).trim() || null : null,
      party: party || '(no ledger)',
      amount: round2(Math.abs(dr || cr)), side: dr ? 'DR' : 'CR',
    });
  }
  if (!vouchers.length) throw new Error('No vouchers were found in this Day Book. Check the period you exported has entries.');
  const days = vouchers.map((v) => v.date).sort();
  return { vouchers, from: days[0], to: days[days.length - 1], skipped };
}
