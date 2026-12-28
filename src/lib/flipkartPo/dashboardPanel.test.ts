import { describe, expect, it } from 'vitest';
import { poPanelHtml, withPoPanel } from './dashboardPanel';
import type { ClientPoRow } from './rules';

const totals = { pos: 2, poValue: 209029.2, invoiced: 66925.2, grnValue: 66000, received: 0, pending: 66000, overdue: 0 };
const rows: ClientPoRow[] = [
  { platform: 'BLINKIT', poNo: '52336010024103', poDate: '2026-12-21', poValue: 66925.2, deliveryDate: '2026-12-25', invoiced: 66925.2, grnValue: 66000, received: 0, pending: 66000, overdue: 0, status: '', tone: 'wait',
    invoices: [{ no: 'SKS/<b>1', date: '2026-12-25', value: 66925.2, grnDate: '2026-12-26', grnNo: 'G-9', grnValue: 66000, dueOn: '2027-01-25', payments: [], received: 0, pending: 66000, deducted: 0, late: 0, status: 'Payment not due yet', tone: 'wait' }] },
  { platform: 'FLIPKART', poNo: 'FKM-77', poDate: '2026-12-22', poValue: 142104, deliveryDate: null, invoices: [], invoiced: 0, grnValue: 0, received: 0, pending: 0, overdue: 0, status: 'Delivery date awaited', tone: 'wait' },
];

describe('poPanelHtml', () => {
  const html = poPanelHtml(rows, totals, '/client/orders');
  it('shows the six figures and a line per invoice under its PO', () => {
    expect(html).toContain('₹2,09,029');
    expect(html).toContain('2 purchase orders');
    expect(html).toContain('52336010024103');
    expect(html).toContain('25 Jan 2027');
    expect(html).toContain('₹66,000 pending');
    expect(html).toContain('Flipkart Minutes');
    expect(html).toContain('No invoice yet');
    expect(html).toContain('href="/client/orders"');
  });
  it('never lets text from a document through as markup', () => {
    expect(html).toContain('SKS/&lt;b&gt;1');
    expect(html).not.toContain('SKS/<b>1');
  });
  it('says so when there is no PO yet', () => {
    expect(poPanelHtml([], { ...totals, pos: 0, poValue: 0 }, null)).toContain('No purchase order yet');
  });
});

describe('the platform chooser', () => {
  const html = poPanelHtml(rows, totals, null);
  it('offers all platforms, then Blinkit, Flipkart Minutes and First Club, with the count of POs', () => {
    expect([...html.matchAll(/data-bbpo-pick="(\w+)" aria-pressed="(\w+)">([^<]+)<i>(\d+)</g)].map((m) => m.slice(1).join('|'))).toEqual(['ALL|true|All platforms|2', 'BLINKIT|false|Blinkit|1', 'FLIPKART|false|Flipkart Minutes|1', 'FIRSTCLUB|false|First Club|0']);
  });
  it('carries the figures of each platform, only the first set shown', () => {
    expect([...html.matchAll(/data-bbpo-set="(\w+)"( hidden)?/g)].map((m) => `${m[1]}${m[2] ?? ''}`)).toEqual(['ALL', 'BLINKIT hidden', 'FLIPKART hidden', 'FIRSTCLUB hidden']);
    expect(html.split('data-bbpo-set="BLINKIT"')[1].split('data-bbpo-set')[0]).toContain('₹66,925');
    expect(html.split('data-bbpo-set="FIRSTCLUB"')[1].split('</div></div>')[0]).toContain('0 purchase orders');
  });
  it('marks each line with its platform', () => {
    expect((html.match(/<tr[^>]*data-bbpo-p="BLINKIT"/g) ?? []).length).toBe(1);
    expect((html.match(/<tr[^>]*data-bbpo-p="FLIPKART"/g) ?? []).length).toBe(1);
  });
});

describe('withPoPanel', () => {
  it('adds the tab to an engine page and leaves any other page alone', () => {
    const page = '<html><head><title>x</title></head><body><div class="wrap"><div class="navrow"><button class="on">Sales</button></div></div></body></html>';
    const out = withPoPanel(page, rows, totals, null);
    expect(out).toContain('id="bbpo"');
    expect(out.indexOf('.bbpo-hide')).toBeLessThan(out.indexOf('</head>'));
    expect(out.indexOf('id="bbpo"')).toBeLessThan(out.lastIndexOf('</body>'));
    expect(withPoPanel('<html><body>plain</body></html>', rows, totals, null)).toBe('<html><body>plain</body></html>');
  });
});
