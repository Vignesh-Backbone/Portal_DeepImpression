/**
 * Proposal decks and docs (made with Claude, kept on Drive): which is the latest for a brand, and what its commercials
 * say. No Drive calls here. A value is only taken when the deck states it plainly; blanks ("₹____", "[confirm]",
 * "Vineeth to fill"), several monthly fees or several recent versions mean Desk asks instead.
 */
import { brandKey } from './leadCapture';

export interface DeckFile { id: string; name: string; modifiedTime: string; url: string | null }

const DAY = 86_400_000;

/** The decks whose file name names this brand, newest first. */
export function decksFor(files: DeckFile[], brand: string): DeckFile[] {
  const k = brandKey(brand);
  if (k.length < 3) return [];
  return files
    .filter((f) => { const n = brandKey(f.name.replace(/\.(pdf|pptx?|docx?)$/i, '')); return n.includes(k); })
    .sort((a, b) => +new Date(b.modifiedTime) - +new Date(a.modifiedTime));
}

/** The latest deck, and the other versions made within 30 days before it (a sign the numbers may have moved). */
export function latestDeck(files: DeckFile[], brand: string): { deck: DeckFile; others: DeckFile[] } | null {
  const all = decksFor(files, brand);
  if (!all.length) return null;
  const [deck, ...rest] = all;
  return { deck, others: rest.filter((f) => +new Date(deck.modifiedTime) - +new Date(f.modifiedTime) <= 30 * DAY) };
}

export interface Commercials {
  monthly: number[];
  oneTime: number[];
  perUnit: string[];
  percents: string[];
  /** what is missing or still to be confirmed */
  blanks: string[];
  /** monthly fee x 12 + one-time fees, when the deck states them plainly */
  firstYear: number | null;
  /** one line for the lead: "₹75,000/month · ₹50,000 one-time · 3% of ad spend" */
  terms: string;
}

const MONEY = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(lakhs?|lacs?|l\b|crores?|cr\b|k\b)?/gi;
const amount = (num: string, unit?: string) => {
  const n = Number(num.replace(/,/g, ''));
  const u = (unit ?? '').toLowerCase();
  return Math.round(n * (u.startsWith('l') ? 1e5 : u.startsWith('c') ? 1e7 : u === 'k' ? 1e3 : 1));
};
export const inrText = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Reads the fees of a deck or doc: from its quote / commercials part when it has one, else from all of it. */
export function readCommercials(text: string): Commercials {
  const all = String(text ?? '').replace(/\\_/g, '_').replace(/\\\[/g, '[').replace(/\\\]/g, ']');
  const start = all.search(/\b(quote|commercials|pricing|fees|investment)\b\s*\n/i);
  const part = start >= 0 ? all.slice(start) : all;
  const lines = part.split('\n').map((l) => l.trim()).filter(Boolean);
  const out: Commercials = { monthly: [], oneTime: [], perUnit: [], percents: [], blanks: [], firstYear: null, terms: '' };
  let monthlyTable = false; // inside a fee table under a "Monthly retainer" heading: its rupee cells are monthly fees
  lines.forEach((line, i) => {
    const near = [lines[i - 2] ?? '', lines[i - 1] ?? '', line].join(' ');
    if (/^monthly (retainer|fee)s?$/i.test(line)) monthlyTable = true;
    else if (/^(one-?time|set-?up|per (sku|unit)|terms)\b/i.test(line)) monthlyTable = false;
    if (/_{3,}|\[confirm\]|to fill|\bTBC\b|\bTBD\b|\[(?:fee|commission|margin|term)/i.test(line)) {
      const what = (lines[i - 2] && !/[₹%_]/.test(lines[i - 2]) ? lines[i - 2] : lines[i - 1] ?? '').replace(/\s+/g, ' ').slice(0, 60);
      out.blanks.push(`${what ? `${what}: ` : ''}${line.replace(/\s+/g, ' ').slice(0, 60)}`);
    }
    for (const m of line.matchAll(MONEY)) {
      const v = amount(m[1], m[2]);
      if (!v) continue;
      if (/\/\s*(sku|unit|asin|piece)|per\s+(sku|unit|asin|piece)/i.test(near)) out.perUnit.push(`${inrText(v)} per unit`);
      else if (/\/\s*month|per\s+month|monthly|\/mo\b|retainer/i.test(near)) out.monthly.push(v);
      else if (/one-?time|set-?up|onboarding|launch fee/i.test(near)) out.oneTime.push(v);
      else if (monthlyTable) out.monthly.push(v);
    }
    for (const m of line.matchAll(/(\d+(?:\.\d+)?)\s*%\s*(of\s+[a-z ]{3,30})?/gi)) {
      if (/\[confirm\]/i.test(line)) continue;
      out.percents.push(`${m[1]}%${m[2] ? ` ${m[2].trim()}` : ''}`);
    }
  });
  out.percents = [...new Set(out.percents)];
  if (out.monthly.length === 1 || (!out.monthly.length && out.oneTime.length)) out.firstYear = (out.monthly[0] ?? 0) * 12 + out.oneTime.reduce((a, b) => a + b, 0);
  out.terms = [
    ...out.monthly.map((v) => `${inrText(v)}/month`), ...out.oneTime.map((v) => `${inrText(v)} one-time`), ...out.perUnit, ...out.percents,
  ].join(' · ');
  return out;
}

export interface DeckValue { value: number | null; terms: string; why: string | null }

/** The deal value to put on the lead, or why Desk should ask instead. */
export function dealValue(c: Commercials, otherVersions: number): DeckValue {
  if (c.blanks.length) return { value: null, terms: c.terms, why: `the deck still has blanks (${c.blanks.slice(0, 3).join('; ')})` };
  if (c.monthly.length > 1) return { value: null, terms: c.terms, why: `the deck has ${c.monthly.length} monthly fees (${c.monthly.map(inrText).join(', ')}): which one is the deal?` };
  if (c.firstYear == null) return { value: null, terms: c.terms, why: c.terms ? `the deck has only ${c.terms}, no fixed fee to value` : 'no fees found in the deck' };
  if (otherVersions > 0) return { value: null, terms: c.terms, why: `${otherVersions + 1} versions of the deck in the last 30 days: is the latest the one sent?` };
  return { value: c.firstYear, terms: c.terms, why: null };
}

// ── The final proposal, as sent ──────────────────────────────────────────────

export interface FinalFees { monthlyInr: number; oneTimeInr?: number | null; variable?: string | null; extra?: string | null }

/**
 * The deal value and fee line for the proposal actually sent. The value is the first year of fixed fees
 * (monthly × 12 + one-time); the variable fee and any optional add-ons stay in the terms, as they are not known upfront.
 */
export function finalDeal(f: FinalFees): { value: number; terms: string } {
  const monthly = Math.max(0, Math.round(f.monthlyInr || 0));
  const oneTime = Math.max(0, Math.round(f.oneTimeInr || 0));
  const terms = [
    monthly ? `${inrText(monthly)}/month` : '', oneTime ? `${inrText(oneTime)} one-time` : '',
    f.variable?.trim() ? `+ ${f.variable.trim().replace(/^\+\s*/, '')}` : '', f.extra?.trim() ? `(${f.extra.trim()})` : '',
  ].filter(Boolean).join(' · ');
  return { value: monthly * 12 + oneTime, terms };
}

/** A first guess at the fees of a sent proposal, to fill the form: the biggest monthly fee is the full scope quoted. */
export function guessFinalFees(text: string): { monthlyInr: number | null; oneTimeInr: number | null; variable: string; others: string } {
  const c = readCommercials(text);
  const monthly = c.monthly.length ? Math.max(...c.monthly) : null;
  const rest = [...new Set(c.monthly.filter((v) => v !== monthly))].map((v) => `${inrText(v)}/month`);
  return {
    monthlyInr: monthly, oneTimeInr: c.oneTime.length ? c.oneTime.reduce((a, b) => a + b, 0) : null,
    variable: c.percents.find((x) => / of /.test(x)) ?? c.percents[0] ?? '', others: [...rest, ...c.perUnit].join(' · '),
  };
}
