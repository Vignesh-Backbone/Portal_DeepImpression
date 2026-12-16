/**
 * Wins for a brand (money saved, extra sales) found in the mails and conversations Desk already reads for tasks
 * (Vineeth, 16 Dec 2026, after a ₹18,715 saving for Salpido sat in a mail and never reached the brand's page). Pure:
 * what the model is asked, and the checks on its answer. winCaptureServer.ts saves them, waiting for approval.
 */
import { CURRENCIES, JOBS, type Team } from '@/lib/clientWork';

export const WIN_RULES = `Also list WINS the team brought a brand (wins): money saved or extra sales, with an amount.
- MONEY_SAVED: a wrong charge, claim, deduction or fee found and corrected; a claim, dispute or reimbursement approved or paid to the brand; a penalty avoided. EXTRA_SALES: sales the text says came from the team's work (a deal, launch, fixed listing).
- example: "My calculation totals 3,89,344, whereas the distributor's working shows 4,08,059, with a difference of 18,715" is MONEY_SAVED 18715 for that brand: the team found an over-charge;
- amount: only the part saved or gained, as a plain number, and it must be written in the text (or be the difference of two amounts written there); currency INR, AED, SAR or USD;
- confirmed: true only when the text shows the other side agreed, booked or paid it; false when it was found but is still to be agreed;
- brand: from the brand list, or empty when the conversation is already about one brand; done_by: email of the team member who did the work, or empty when not clear;
- title: one plain line the brand will read, past tense, saying what was done, without blaming anyone, e.g. "Corrected Cocoblu's November Contra COGS from ₹4,08,059 to ₹3,89,344"; how: how the amount was worked out, in a few words;
- evidence: the text's own words that show the amount;
- not a win: normal sales or payments, invoices, targets, forecasts, plans, discounts given away, claims only raised and not yet answered, differences that go against the brand, money saved for the agency itself, and totals or recaps of earlier wins. At most 3. Report none when unsure.`;

export const WINS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'What was done, in words the brand will read' },
      kind: { type: 'string', enum: ['MONEY_SAVED', 'EXTRA_SALES'] },
      amount: { type: 'number', description: 'Only the part saved or gained' },
      currency: { type: 'string', enum: [...CURRENCIES] },
      how: { type: 'string', description: 'How the amount was worked out' },
      brand: { type: 'string', description: 'Brand name from the brand list, or empty' },
      done_by: { type: 'string', description: 'Email of the team member who did it, or empty' },
      confirmed: { type: 'boolean', description: 'true when the other side agreed, booked or paid it' },
      sure: { type: 'boolean' },
      evidence: { type: 'string', description: 'The text\'s own words that show the amount' },
    },
    required: ['title', 'kind', 'amount', 'currency', 'how', 'confirmed', 'sure', 'evidence'],
  },
};

export interface FoundWin { title: string; kind: 'MONEY_SAVED' | 'EXTRA_SALES'; amount: number; currency: string; how: string; brand: string | null; doneById: string | null; confirmed: boolean; evidence: string }

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const TIMES: Record<string, number> = { k: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };

/** Every amount written in a text: "₹*3,89,344*", "901.00", "1.2 lakh", "18k". */
export function amountsIn(text: string): number[] {
  return [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lacs?|l|crores?|cr)?(?![a-z0-9])/gi)]
    .map((m) => Number(m[1].replace(/,/g, '')) * (m[2] ? TIMES[m[2].toLowerCase()] : 1)).filter((n) => Number.isFinite(n) && n > 0);
}

/** The amount is written in the text, or is the difference of two amounts in the words quoted. */
export function amountShown(amount: number, text: string, evidence: string): boolean {
  if (amountsIn(text).some((n) => Math.abs(n - amount) < 1)) return true;
  const q = amountsIn(evidence);
  return q.some((a) => q.some((b) => Math.abs(a - b - amount) < 1));
}

/** Keeps only wins the rules allow: sure, a known brand, quoted from the text, with an amount that is really there. */
export function acceptWins(raw: unknown, ctx: { team: { id: string; email: string }[]; brands: string[]; text: string }): FoundWin[] {
  const list = (raw as { wins?: unknown })?.wins;
  if (!Array.isArray(list)) return [];
  const text = squash(ctx.text), out: FoundWin[] = [];
  for (const w of list as Record<string, unknown>[]) {
    if (w?.sure !== true) continue;
    const kind = String(w.kind ?? ''), currency = String(w.currency ?? ''), amount = Number(w.amount);
    const title = String(w.title ?? '').trim().replace(/\s+/g, ' ').slice(0, 200), how = String(w.how ?? '').trim().replace(/\s+/g, ' ').slice(0, 300), evidence = String(w.evidence ?? '').trim();
    if ((kind !== 'MONEY_SAVED' && kind !== 'EXTRA_SALES') || !(CURRENCIES as readonly string[]).includes(currency) || !Number.isFinite(amount) || amount <= 0 || amount > 1e11) continue;
    if (title.length < 5 || how.length < 5) continue;
    const proof = squash(evidence);
    if (proof.length < 8 || !text.includes(proof.slice(0, 120)) || !amountShown(amount, ctx.text, evidence)) continue;
    const b = squash(String(w.brand ?? '')), brand = b ? ctx.brands.find((n) => squash(n) === b) ?? null : null;
    if (b && !brand) continue; // a brand Desk does not know: leave it to a person
    const by = String(w.done_by ?? '').trim().toLowerCase();
    out.push({ title, kind, amount, currency, how, brand, doneById: ctx.team.find((p) => p.email.toLowerCase() === by)?.id ?? null, confirmed: w.confirmed === true, evidence: evidence.slice(0, 300) });
    if (out.length === 3) break;
  }
  return out;
}

/** The same win told twice: the same amount, or one of them rounded to the thousand ("about 18,000" for 18,715). */
export function sameAmount(a: number, b: number): boolean {
  if (Math.abs(a - b) < 1) return true;
  const rounds = (r: number, x: number) => r >= 1000 && r % 1000 === 0 && x % 1000 !== 0 && Math.abs(r - x) < 1000;
  return rounds(a, b) || rounds(b, a);
}

export function jobFor(team: Team, text: string): string {
  if (team === 'OPERATIONS' && /claim|reimburs|dispute/i.test(text)) return 'Claims and reimbursements';
  if (team === 'OPERATIONS' && /reconcil|payment|fee|cogs|deduction/i.test(text)) return 'Payment and fee reconciliation';
  return JOBS[team][JOBS[team].length - 1];
}
