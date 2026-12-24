/**
 * Reads a bank statement line: who it is with, and what kind of money it is. No database here.
 *
 * The category is worked out from the narration (HDFC-style narrations are understood best). When someone
 * corrects a line, a rule is saved ("narration contains X → category Y") and rules always win.
 */
export const CATEGORIES = [
  'Client receipts', 'Tax refund', 'Refunds & reversals', 'Loans & owner funds', 'Other receipts',
  'Salaries', 'PF (EPFO)', 'TDS & income tax', 'GST', 'Professional tax',
  'Rent', 'Utilities', 'Software & card spends', 'Amazon payments', 'Vendors & professionals',
  'Marketing & ads', 'Travel', 'Office expenses', 'UPI payments', 'Bank charges',
  'Own account transfer', 'Other payments',
] as const;
export type Category = (typeof CATEGORIES)[number] | string;

/** Moving money between the company's own accounts is neither income nor spending. */
export const TRANSFER = 'Own account transfer';
/** Money to the government or held for staff: shown apart from running costs. */
export const STATUTORY = ['PF (EPFO)', 'TDS & income tax', 'GST', 'Professional tax'];

export interface Rule { match: string; category: string }
export interface LineLike { narration: string; withdrawal: number; deposit: number }

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const KEEP_UPPER = new Set(['LLP', 'LLC', 'PVT', 'LTD', 'EPFO', 'GST', 'UPI', 'HDFC', 'CBDT', 'JP', 'BSY', 'NBD', 'PJSC', 'II', 'USD']);

/** "WESTERNCOM PRIVATE LIMITED" → "Westerncom Private Limited". */
export function niceName(s: string): string {
  return clean(s).split(' ').map((w) => {
    const bare = w.replace(/[^A-Za-z]/g, '');
    if (KEEP_UPPER.has(bare.toUpperCase())) return w.toUpperCase();
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(' ');
}

const FIXED: [RegExp, string][] = [
  [/\/EPFO\b/, 'EPFO'],
  [/RAZPGOVTOFKARNATAKA/, 'Govt of Karnataka'],
  [/^CBDT\//, 'Income Tax Dept (CBDT)'],
  [/^GST\/BANK/, 'GST'],
  [/PAYUAMAZON/, 'Amazon'],
  [/-BILLPAY-/, 'Bill payment'],
  [/^DC INTL POS TXN (MARKUP|DCC)/, 'Bank (foreign card fee)'],
  [/^IMPS P2P /, 'Bank (IMPS fee)'],
  [/^POS DECCHG/, 'Bank (card decline fee)'],
  [/^INW /, 'Foreign inward remittance'],
  [/^DEBIT CARD PUR ADJ/, 'Card adjustment'],
  [/^UPIRET/, 'UPI return'],
  [/ (CGST|SGST|IGST)$/, 'Bank charges'],
];

/** A card merchant without the city, PIN or phone number the bank puts before or after it: "MUMBAI GOOGLEWORKSP" stays, "+1888… ZOOM.US" → "Zoom.us". */
function merchant(s: string): string {
  const t = s.replace(/(^| )\+?\d[\d-]{5,}( |$)/g, ' ').replace(/^\d{6} /, '');
  return niceName(t) || niceName(s);
}

/** The other side of a bank line, as well as the narration lets us tell. */
export function partyOf(narration: string): string {
  const s = clean(narration).toUpperCase();
  for (const [re, name] of FIXED) if (re.test(s)) return name;
  const dash = s.split('-').map((p) => p.trim());
  let m: RegExpMatchArray | null;

  if (/^(NEFT|RTGS) (CR|DR)$/.test(dash[0]) && dash[2]) return niceName(dash[2]);
  if (dash[0] === 'IMPS' && dash[2] && /[A-Z]{3}/.test(dash[2])) return niceName(dash[2]);
  if (dash[0] === 'UPI' && dash[1]) return niceName(dash[1]);
  if (/^\d{8,}$/.test(dash[0]) && dash[1] === 'TPT') return niceName(dash[dash.length - 1]);
  if (/^(\d+:)?FT\b/.test(s)) {
    const named = dash.filter((p) => /[A-Z]{3}/.test(p) && !/^(\d+:)?FT$/.test(p) && p !== 'CR' && p !== 'DR' && !/^C?\d+$/.test(p));
    if (named.length) return niceName(named[named.length - 1]);
  }
  if ((m = s.match(/^ME DC SI \S+ (.+)$/))) return merchant(m[1]);
  if ((m = s.match(/^(?:CRV )?POS \S+ (.+)$/))) return merchant(m[1].replace(/^\d+ \d{2}[A-Z]{3}\d{2} [\d:]+ /, ''));
  if ((m = s.match(/\/PAYU([A-Z]+)$/))) return niceName(m[1]);
  return niceName(s.slice(0, 40));
}

/** The words a person typed with the transfer ("RENT APRIL26", "SALARY ARUN"), when the bank keeps them. */
export function remarkOf(narration: string): string | null {
  const s = clean(narration).toUpperCase();
  const dash = s.split('-').map((p) => p.trim());
  if (/^(NEFT|RTGS) DR$/.test(dash[0]) && dash.length >= 6) return dash[dash.length - 1] || null;
  if (/^\d{8,}$/.test(dash[0]) && dash[1] === 'TPT' && dash.length >= 4) return dash.slice(2, -1).join('-') || null;
  if (dash[0] === 'IMPS' && dash.length >= 6) return dash[dash.length - 1] || null;
  if (dash[0] === 'UPI' && dash.length >= 6) return dash[dash.length - 1] || null;
  return null;
}

function auto(l: LineLike): string {
  const s = clean(l.narration).toUpperCase();
  const out = l.withdrawal > 0;
  if (/\bLOAN\b/.test(s)) return 'Loans & owner funds';
  if (out) {
    if (/RAZORPAY SOFTWARE/.test(s) || /\bSALARY\b|\bSALARY[A-Z]+$|-SALARY/.test(s)) return 'Salaries';
    if (/\/EPFO\b/.test(s)) return 'PF (EPFO)';
    if (/^GST\/BANK/.test(s)) return 'GST';
    if (/^CBDT\//.test(s)) return 'TDS & income tax';
    if (/RAZPGOVTOFKARNATAKA/.test(s)) return 'Professional tax';
    if (/PAYUAMAZON/.test(s)) return 'Amazon payments';
    if (/\bRENT/.test(s)) return 'Rent';
    if (/-BILLPAY-/.test(s)) return 'Utilities';
    if (/^DC INTL POS TXN|^IMPS P2P |^POS DECCHG| (CGST|SGST|IGST)$|\bCHARGES?\b|\bCHGS?\b/.test(s)) return 'Bank charges';
    if (/^(ME DC SI|POS) /.test(s)) return 'Software & card spends';
    if (/^UPI-/.test(s)) return 'UPI payments';
    if (/^(NEFT|RTGS) DR-|^IMPS-|^\d{8,}-TPT-/.test(s)) return 'Vendors & professionals';
    return 'Other payments';
  }
  if (/TAX REFUND/.test(s)) return 'Tax refund';
  if (/^(CRV|POS|ME DC SI) |PUR ADJ|^UPIRET|\bREVERSAL\b|\bRETURN/.test(s)) return 'Refunds & reversals';
  if (/^UPI-/.test(s)) return 'Other receipts';
  return 'Client receipts';
}

/** Category and party for one line. A saved rule wins over the built-in reading; the longest matching rule wins. */
export function categorise(l: LineLike, rules: Rule[] = []): { category: string; party: string; byRule: boolean } {
  const s = clean(l.narration).toUpperCase();
  let hit: Rule | null = null;
  for (const r of rules) if (r.match && s.includes(r.match) && (!hit || r.match.length > hit.match.length)) hit = r;
  return { category: hit ? hit.category : auto(l), party: partyOf(l.narration), byRule: !!hit };
}

/** The text a new rule should look for when a person recategorises this line: the party as the bank wrote it. */
export function ruleTextFor(narration: string): string {
  const s = clean(narration).toUpperCase();
  const party = partyOf(narration).toUpperCase();
  if (party && s.includes(party)) return party;
  return s.slice(0, 40);
}
