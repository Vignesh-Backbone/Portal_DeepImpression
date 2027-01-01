import { describe, expect, it } from 'vitest';
import { readReco, recoPlatform, recosOf, summarySections } from './brandReco';
import { pricesPage, recoPage, withBrandLinks } from './brandPagesHtml';

const summary = [
  ['HAMMER - Zepto Account Reconciliation, Oct-Dec 2026'], ['Hammer Lifestyle vs ZEPTO. PO -> invoice -> GRN -> payment.'], [],
  ['1. Headline figures'],
  ['Invoices booked Oct-Dec 2026 (count)', 528, 'PAID 472, BOOKED 56'],
  ['Invoiced value (invoice list, net of TDS)', 71216931.114],
  ['   of which PAID invoices', 66773612.22],
  ['Net payments received Oct-Dec 2026', 71300018.02],
  ['Ledger balance at 31 Dec 2026 (payable to Hammer)', 4399387.55, 'ledger shows credit balances as negative'],
  [],
  ['3. Ledger balance roll-forward'],
  ['Month', 'Opening', 'Invoices', 'Closing'],
  ['Oct 2026', 8502094.52, 18937856.04, 3426523.47],
  ['The 5% hold adjustment pairs net to zero in the ledger, so they do not affect the balance at all.'],
];
const book = { name: 'Hammer_Zepto_Account_Reco_Oct-Dec-2026.xlsx', modifiedTime: '2027-01-01T14:00:00Z', sheets: [
  { name: 'Summary', rows: summary },
  { name: 'Invoice_Reco', rows: [['Invoice No', 'PO No', 'Invoice Booked Date', 'Invoice Amount (net of TDS)', 'Internal Reference (ledger doc)', 'Reco Status'], ['HL/1', 'P1', 46334, 81521.654, '1901', 'Paid in full'], ['HL/2', 'P2', 46335, 10, '1902', 'GRN short'], [null, null, null, null, null, null]] },
  { name: 'Notes', rows: [['Notes: sources'], ['Scope', 'Hammer to Zepto'], ['', '']] },
] };

describe('an account reconciliation workbook', () => {
  it('knows its platform from the file name', () => {
    expect(recoPlatform('Hammer_', 'Hammer_Zepto_Account_Reco_Oct-Dec-2026.xlsx')).toBe('Zepto');
    expect(recoPlatform('Hammer_', 'Hammer_Blinkit_Account-Reco.xlsx')).toBe('Blinkit');
    expect(recoPlatform('Hammer_', 'Hammer_Zepto_Account_Reco_Oct-Dec-2026.csv')).toBeNull();
    expect(recoPlatform('Hammer_', 'Hammer_Zepto_Invoice_Price.xlsx')).toBeNull();
  });

  it('keeps the summary as its numbered sections', () => {
    const s = summarySections(summary);
    expect(s.map((x) => x.title)).toEqual(['1. Headline figures', '3. Ledger balance roll-forward']);
    expect(s[0].rows.map((r) => r.kind)).toEqual(['row', 'row', 'sub', 'row', 'row']);
    expect(s[0].rows[1].cells).toEqual(['Invoiced value (invoice list, net of TDS)', 71216931.11]);
    expect(s[1].rows.map((r) => r.kind)).toEqual(['head', 'row', 'note']);
  });

  it('reads the tiles and the invoice table, with Excel days as dates', () => {
    const r = readReco('Zepto', book)!;
    expect(r.title).toBe('HAMMER - Zepto Account Reconciliation, Oct-Dec 2026');
    expect(r.tiles).toEqual([{ label: 'Invoiced', value: 71216931.11, note: '' }, { label: 'Payments received', value: 71300018.02, note: '' }, { label: 'Balance payable to the brand', value: 4399387.55, note: 'ledger shows credit balances as negative' }]);
    const t = r.tables[0];
    expect(t.rows).toEqual([['HL/1', 'P1', '2026-11-08', 81521.65, '1901', 'Paid in full'], ['HL/2', 'P2', '2026-11-09', 10, '1902', 'GRN short']]);
    expect(t.head[t.filter]).toBe('Reco Status');
    expect(t.show.map((i) => t.head[i])).toEqual(['Invoice No', 'PO No', 'Invoice Booked Date', 'Invoice Amount (net of TDS)', 'Reco Status']);
    expect(r.notes).toEqual([['Scope', 'Hammer to Zepto']]);
    expect(readReco('Zepto', { ...book, sheets: [{ name: 'Sheet1', rows: [['a']] }] })).toBeNull();
  });

  it('takes the newest workbook of each platform', () => {
    const old = { ...book, name: 'Hammer_Zepto_Account_Reco_Jul-Sep-2026.xlsx', modifiedTime: '2026-10-01T00:00:00Z' };
    expect(recosOf('Hammer_', [old, book, { ...book, name: 'Boat_Zepto_Account_Reco.xlsx' }]).map((r) => r.file)).toEqual(['Hammer_Zepto_Account_Reco_Oct-Dec-2026.xlsx']);
  });
});

describe('the brand pages', () => {
  const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  it('hold their data without letting it break out of the page', () => {
    const evil = '</script><img src=x onerror=alert(1)>';
    const reco = recoPage({ label: 'HAMMER', logo: null, recos: [{ ...readReco('Zepto', book)!, title: evil }], back: '/d', prices: '/d/prices' });
    const prices = pricesPage({ label: 'HAMMER', logo: '/logo.png', api: '/d/prices', back: '/d', reco: '/d/reco', me: 'Asha', rows: [{ platform: 'Zepto', sku: '1', code: '', product: evil, category: '', mrp: 1, units: 1, filePrice: null, enteredPrice: null, cogs: null, chargePct: null, by: null, at: null }] });
    for (const html of [reco, prices]) {
      expect(html).not.toContain(evil);
      expect(scripts(html)).toHaveLength(2);
      for (const s of scripts(html)) expect(() => new Function(s)).not.toThrow();
    }
    expect(recoPage({ label: 'HAMMER', logo: null, recos: [], back: '/d', prices: '/d/prices' })).toContain('No reconciliation yet');
  });
  it('adds the two links to the dashboard', () => {
    const html = withBrandLinks('<html><body><p>x</p></body></html>', [{ label: 'Prices and costs', href: '/d/prices' }]);
    expect(html).toContain('href="/d/prices"');
    expect(html.indexOf('data-brand-links')).toBeLessThan(html.indexOf('</body>'));
  });
});
