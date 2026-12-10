/** Monthly ad budgets: pure helpers (no database), so they can be tested on their own. */

export const BUDGET_PLATFORMS = ['Amazon India', 'Amazon UAE', 'Amazon KSA', 'Amazon US', 'Flipkart', 'Blinkit', 'Zepto', 'Swiggy Instamart', 'BigBasket', 'Myntra', 'Nykaa', 'Noon UAE', 'Noon KSA', 'Meta', 'Google', 'Other'] as const;

/** Who is reminded to upload budgets at the start of each month (Anju Nair, asked for by Vineeth on 10 Dec 2026). */
export const BUDGET_OWNER_IDS = ['c493nlazeaubf233ra73l5a5o'];

export interface BudgetRow { platform: string; amount: number; currency: string }

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** The month (YYYY-MM) in India time, `offset` months from now. */
export function istMonth(now = new Date(), offset = 0): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export const istDay = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).getUTCDate();

export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The usual currency for a platform: UAE → AED, KSA → SAR, US → USD, otherwise INR. */
export function currencyFor(platform: string): string {
  if (/uae/i.test(platform)) return 'AED';
  if (/ksa|saudi/i.test(platform)) return 'SAR';
  if (/\bus\b/i.test(platform)) return 'USD';
  return 'INR';
}

/** "3.5 Lakhs" → 350000, "1 lakh" → 100000, "1.2 Cr" → 12000000, "75k" → 75000, "₹2,50,000" → 250000. Null if not a number. */
export function parseAmount(text: string): number | null {
  const t = text.toLowerCase().replace(/[₹,\s]|rs\.?|inr|aed|sar|usd/g, '');
  const m = /^(\d+(?:\.\d+)?)(lakhs?|lacs?|l|crores?|cr|k)?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]), u = m[2] ?? '';
  const mult = /^(lakhs?|lacs?|l)$/.test(u) ? 1e5 : /^(crores?|cr)$/.test(u) ? 1e7 : u === 'k' ? 1e3 : 1;
  return Math.round(n * mult * 100) / 100;
}

/** Match a typed platform name to the list ("Big basket" → BigBasket, "Swiggy" → Swiggy Instamart, "Amazon" → Amazon India). */
export function matchPlatform(text: string): string | null {
  const k = text.toLowerCase().replace(/[^a-z]/g, '');
  if (!k) return null;
  const alias: Record<string, string> = { swiggy: 'Swiggy Instamart', instamart: 'Swiggy Instamart', amazon: 'Amazon India', bb: 'BigBasket', fk: 'Flipkart' };
  if (alias[k]) return alias[k];
  return BUDGET_PLATFORMS.find((p) => p.toLowerCase().replace(/[^a-z]/g, '') === k) ?? BUDGET_PLATFORMS.find((p) => p.toLowerCase().replace(/[^a-z]/g, '').startsWith(k)) ?? null;
}

/**
 * Lines pasted from Excel, a chat or a mail: "Swiggy- 3.5 Lakhs", "Blinkit<TAB>700000", "Big basket : 1 lakh".
 * Returns the rows it understood and the lines it could not read.
 */
export function parsePasted(text: string): { rows: BudgetRow[]; skipped: string[] } {
  const rows: BudgetRow[] = [], skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(.*?[a-z].*?)\s*(?:[-–:=\t,]|\s)\s*([₹]?\s*[\d.,]+\s*[a-z.]*)\s*$/i.exec(line);
    const platform = m ? matchPlatform(m[1]) : null, amount = m ? parseAmount(m[2]) : null;
    if (!platform || amount === null) { skipped.push(line); continue; }
    const at = rows.findIndex((r) => r.platform === platform);
    const row = { platform, amount, currency: currencyFor(platform) };
    if (at >= 0) rows[at] = row; else rows.push(row);
  }
  return { rows, skipped };
}
