/**
 * Invoices and bills picked up from mail (info@ is in CC on every invoice), and how they sit beside Tally. No database here.
 *
 * Rules (Vineeth, 9 Dec 2026):
 *  - A captured invoice or bill counts in the P&L only while no uploaded Tally Day Book covers its date. It fills the gap.
 *  - Once a Day Book covers that date, Tally is the record: the captured one is never added on top. It is then shown as
 *    "In Tally" (a matching voucher was found) or "Not in Tally" (so someone can check why it was not booked).
 *  - Bank statements never add income or cost. They only mark a captured invoice or bill as paid.
 */
import { key } from './sheet';

export interface DocLike { id: string; kind: string; date: string; party: string; amount: number; docNo: string | null; ignored: boolean }
export interface TallyLike { date: string; kind: string; party: string; amount: number; vchNo?: string | null }
export interface BankLine { date: string; withdrawal: number; deposit: number }
export interface Range { from: string; to: string }
export type DocState = 'COUNTED' | 'IN_TALLY' | 'NOT_IN_TALLY' | 'WORKBOOK' | 'IGNORED';
export interface DocReview { id: string; state: DocState; tallyDate: string | null; paidOn: string | null }

const NEAR_DAYS = 10;      // Tally may book an invoice a few days either side of its date
const PAID_WITHIN = 180;   // look this many days ahead in the bank for the payment
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const same = (a: number, b: number) => Math.abs(a - b) <= 1;

export const isCovered = (day: string, ranges: Range[]) => ranges.some((r) => day >= r.from && day <= r.to);

/** The same invoice sent twice (a reminder, a corrected mail, a forward) is one invoice. */
export function sameDoc(a: Pick<DocLike, 'kind' | 'date' | 'party' | 'amount' | 'docNo'>, b: Pick<DocLike, 'kind' | 'date' | 'party' | 'amount' | 'docNo'>) {
  if (a.kind !== b.kind || key(a.party) !== key(b.party)) return false;
  if (a.docNo && b.docNo) return key(a.docNo) === key(b.docNo);
  return a.date === b.date && same(a.amount, b.amount);
}

export function reviewDocs(input: {
  docs: DocLike[]; vouchers: TallyLike[]; ranges: Range[]; bank: BankLine[]; tallyFrom?: string | null;
  /** Which plan line a party name belongs to, and that line's GST and TDS rates (null when it is not matched to a line). */
  lineOf: (party: string) => { id: string; gstRate: number; tdsRate: number } | null;
}): { reviews: DocReview[]; provisional: TallyLike[] } {
  const { docs, vouchers, ranges, bank, lineOf } = input;
  const usedVch = new Set<number>(), usedBank = new Set<number>();
  const sameParty = (a: string, b: string) => {
    if (key(a) === key(b)) return true;
    const la = lineOf(a), lb = lineOf(b);
    return !!la && !!lb && la.id === lb.id;
  };
  const reviews: DocReview[] = [];
  const provisional: TallyLike[] = [];

  for (const d of [...docs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    // paid? a deposit (client invoice) or withdrawal (bill) of the full amount, or the amount less TDS
    let paidOn: string | null = null;
    if (!d.ignored) {
      const line = lineOf(d.party);
      const lessTds = line && line.tdsRate ? d.amount - (d.amount / (1 + (line.gstRate || 0))) * line.tdsRate : null;
      const hit = bank.findIndex((b, i) => {
        if (usedBank.has(i)) return false;
        const g = gap(d.date, b.date);
        if (g < 0 || g > PAID_WITHIN) return false;
        const got = d.kind === 'SALES' ? b.deposit : b.withdrawal;
        return got > 0 && (same(got, d.amount) || (lessTds != null && same(got, lessTds)));
      });
      if (hit >= 0) { usedBank.add(hit); paidOn = bank[hit].date; }
    }

    if (d.ignored) { reviews.push({ id: d.id, state: 'IGNORED', tallyDate: null, paidOn: null }); continue; }
    if (input.tallyFrom && d.date.slice(0, 7) < input.tallyFrom) { reviews.push({ id: d.id, state: 'WORKBOOK', tallyDate: null, paidOn }); continue; }

    const hit = vouchers.findIndex((v, i) => {
      if (usedVch.has(i) || v.kind !== d.kind) return false;
      if (d.docNo && v.vchNo && key(d.docNo) === key(v.vchNo) && sameParty(d.party, v.party)) return true;
      return same(v.amount, d.amount) && Math.abs(gap(d.date, v.date)) <= NEAR_DAYS && sameParty(d.party, v.party);
    });
    if (hit >= 0) { usedVch.add(hit); reviews.push({ id: d.id, state: 'IN_TALLY', tallyDate: vouchers[hit].date, paidOn }); continue; }
    if (isCovered(d.date, ranges)) { reviews.push({ id: d.id, state: 'NOT_IN_TALLY', tallyDate: null, paidOn }); continue; }

    reviews.push({ id: d.id, state: 'COUNTED', tallyDate: null, paidOn });
    provisional.push({ date: d.date, kind: d.kind, party: d.party, amount: d.amount, vchNo: d.docNo });
  }
  return { reviews, provisional };
}
