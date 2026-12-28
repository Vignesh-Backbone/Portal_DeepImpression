import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('./server', () => ({}));
vi.mock('@/lib/retail/server', () => ({ json: (v: unknown) => v }));
import { byMonth, cleanPoNo, daysLate, dueDate, escalationMail, invStage, moneyOf, poMoney, remindersFor, stageOf, summary, type Grn, type Invoice, type PoFacts, type Receipt, PO_CLIENT_IDS, poLink, posLink } from './rules';
import { acceptPos, mayHoldPo } from './mail';

const grn: Grn = { date: '2026-12-01', no: 'G1', value: 1000, units: 10, by: 'A', at: '' };
const paid = (amount: number, settles = false): Receipt => ({ id: 'r', date: '2026-12-20', amount, utr: null, note: null, settles, by: 'A', at: '' });
const inv = (x: Partial<Invoice> = {}): Invoice => ({ id: 'i1', no: 'INV1', date: '2026-11-29', value: 1100, units: 10, grn, dueOn: '2026-12-31', receipts: [], escalatedAt: null, escalation: null, by: 'A', at: '', ...x });
const noGrn = { grn: null, dueOn: null };
/** A PO with one invoice (`i` changes it, null = no invoice yet). */
const po = (x: Partial<PoFacts> = {}, i: Partial<Invoice> | null = {}) => ({ id: '1', poNo: 'FK1', brandName: 'Brand', poDate: '2026-11-25', needsCheck: false, deliveryDate: '2026-11-30', value: 1200, invoices: i ? [inv(i)] : [], cancelledAt: null, ...x });

describe('Flipkart PO rules', () => {
  it('payment is due 30 days after the GRN, across months and years', () => {
    expect(dueDate('2026-12-01')).toBe('2026-12-31');
    expect(dueDate('2026-12-22')).toBe('2027-01-21');
    expect(dueDate('2027-01-31')).toBe('2027-03-02');
  });
  it('walks from the PO to the invoice, its GRN and the payment', () => {
    expect(stageOf(po({ needsCheck: true }, null), '2026-12-01')).toBe('CHECK');
    expect(stageOf(po({ deliveryDate: null }, null), '2026-12-01')).toBe('DELIVERY');
    expect(stageOf(po({}, null), '2026-12-01')).toBe('INVOICE');
    expect(stageOf(po({}, noGrn), '2026-12-01')).toBe('GRN');
    expect(stageOf(po({ deliveryDate: null }, noGrn), '2026-12-01')).toBe('GRN');   // invoiced before anyone filled the delivery date
    expect(stageOf(po(), '2026-12-30')).toBe('PAYMENT');
    expect(stageOf(po(), '2026-12-31')).toBe('DUE');
    expect(stageOf(po(), '2027-01-01')).toBe('DUE');
    expect(stageOf(po(), '2027-01-02')).toBe('ESCALATE');
    expect(stageOf(po({}, { escalatedAt: 'x' }), '2027-01-02')).toBe('ESCALATED');
    expect(stageOf(po({}, { escalatedAt: 'x', receipts: [paid(1000)] }), '2027-01-02')).toBe('PAID');
    expect(stageOf(po({ cancelledAt: 'x' }), '2027-01-02')).toBe('CANCELLED');
  });
  it('a PO with several invoices shows the one that needs a person most, and is paid when all are', () => {
    const two = (a: Partial<Invoice>, b: Partial<Invoice>) => po({ invoices: [inv(a), inv({ id: 'i2', no: 'INV2', ...b })] });
    expect(stageOf(two({ receipts: [paid(1000)] }, noGrn), '2026-12-10')).toBe('GRN');
    expect(stageOf(two({ receipts: [paid(1000)] }, { dueOn: '2027-01-20' }), '2027-01-02')).toBe('PAYMENT');
    expect(stageOf(two({}, noGrn), '2027-01-02')).toBe('ESCALATE');
    expect(stageOf(two({ receipts: [paid(1000)] }, { receipts: [paid(1000)] }), '2027-01-02')).toBe('PAID');
    expect(invStage(inv(noGrn), '2027-01-02')).toBe('GRN');
    expect(poMoney(two({ receipts: [paid(400)] }, noGrn))).toEqual({ invoiced: 2200, payable: 1000, paid: 400, outstanding: 600, deducted: 0 });
  });
  it('a part payment leaves the rest pending unless it closes the invoice', () => {
    expect(moneyOf(inv({ receipts: [paid(900)] }))).toEqual({ payable: 1000, paid: 900, outstanding: 100, deducted: 0 });
    expect(moneyOf(inv({ receipts: [paid(900, true)] }))).toEqual({ payable: 1000, paid: 900, outstanding: 0, deducted: 100 });
  });
  it('reminds on the due date and the day after, then asks to escalate, then chases weekly', () => {
    const key = (d: string, i: Partial<Invoice> | null = {}) => remindersFor(po({}, i), d).map((r) => r.key).join() || null;
    expect(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((d) => key(d))).toEqual([null, 'due', 'due', 'escalate']);
    expect(key('2027-01-07', { escalatedAt: 'x' })).toBe('chase');
    expect(key('2027-01-08', { escalatedAt: 'x' })).toBeNull();
    expect(key('2027-01-02', { receipts: [paid(1000)] })).toBeNull();
    expect(key('2026-11-30', noGrn)).toBeNull();
    expect(key('2026-12-01', noGrn)).toBe('grn');
  });
  it('asks for the invoice once the delivery date has passed, and reminds invoice by invoice', () => {
    expect(remindersFor(po({}, null), '2026-11-30')).toEqual([]);
    expect(remindersFor(po({}, null), '2026-12-01')).toEqual([{ key: 'invoice', id: '1', line: 'Flipkart, Brand FK1: delivery was 2026-11-30, add the invoice' }]);
    const both = remindersFor(po({ invoices: [inv(), inv({ id: 'i2', no: 'INV2', ...noGrn })] }), '2027-01-02');
    expect(both.map((r) => [r.key, r.inv])).toEqual([['escalate', 'i1'], ['grn', 'i2']]);
    expect(both[0].line).toBe('Flipkart, Brand FK1, invoice INV1: ₹1,000 is 2 days late');
    expect(remindersFor(po({ cancelledAt: 'x' }), '2027-01-02')).toEqual([]);
  });
  it('adds up the dashboard', () => {
    const list = [po(), po({}, { dueOn: '2026-12-10' }), po({}, { receipts: [paid(1000)] }), po({ deliveryDate: null }, null), po({}, null), po({}, noGrn), po({ cancelledAt: 'x' })];
    expect(summary(list, '2026-12-26')).toEqual({ open: 5, openValue: 5500, delivery: 1, invoice: 1, grn: 1, outstanding: 2000, dueSoon: 1000, overdue: 1000, overdueCount: 1, received: 1000 });
    expect(byMonth(list)).toEqual([{ month: '2026-11', pos: 6, ordered: 7200, invoiced: 4400, grn: 3000, paid: 1000, outstanding: 2000 }]);
    expect(daysLate('2026-12-31', '2027-01-02')).toBe(2);
  });
  it('writes the escalation with the invoice, the amount pending and nothing unescaped', () => {
    const m = escalationMail({ ...po(), brandName: 'A <b>', location: null, paymentDays: 30 }, inv({ receipts: [paid(400)] }), '2027-01-02');
    expect(m.subject).toContain('invoice INV1, ₹600');
    expect(m.html).toContain('INV1, 29 Nov 2026, ₹1,100');
    expect(m.html).toContain('2 days late');
    expect(m.html).not.toContain('<b>,');
    expect(m.html).toContain('A &lt;b&gt;');
  });
});

describe('Flipkart POs in mails', () => {
  it('opens mails that speak of a PO, not others', () => {
    const m = (subject: string, files: string[] = []) => mayHoldPo({ subject, body: '', files });
    expect(m('Purchase Order from Flipkart')).toBe(true);
    expect(m('Flipkart PO#FK123')).toBe(true);
    expect(m('Please see', ['PO_12345.pdf'])).toBe(true);
    expect(m('Position report for Flipkart')).toBe(false);
  });
  it("takes only Flipkart's own POs with a real number, each once", () => {
    const x = { issued_by: 'FLIPKART', po_number: ' fk 123 ', po_date: '2026-12-20', expiry_date: '20/12', brand: 'B', delivery_location: null, total_value: 500, total_units: -1, file_name: null, lines: [{ sku: 'S', name: null, qty: 2, unit_price: 5 }, { sku: null, name: null, qty: 1, unit_price: 1 }] };
    const got = acceptPos({ purchase_orders: [x, x, { ...x, issued_by: 'OTHER', po_number: 'BL999' }, { ...x, po_number: 'TBD' }] });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ poNo: 'FK123', poDate: '2026-12-20', expiryDate: null, value: 500, units: null, lines: [{ sku: 'S', name: '', qty: 2, price: 5 }] });
    expect(acceptPos(null)).toEqual([]);
    expect(cleanPoNo(' ab 1 ')).toBe('AB1');
  });
});

import { PLATFORMS, PLATFORM_KEYS, brandKey, clientFor, clientRow, clientTotals, onPlatform, platformOf, raisedAt } from './rules';
describe('a PO and its client', () => {
  const clients = [{ id: 'sk', name: 'Shrikrishna Sweets' }, { id: 'dh', name: 'Double Horse' }, { id: 's1', name: 'Salpido' }, { id: 's2', name: 'Salpido UAE' }];
  it('finds the client from the name on the PO, and none when unsure', () => {
    expect(brandKey('Sri Krishna Sweets Pvt. Ltd.')).toBe(brandKey('Shrikrishna Sweets'));
    expect(clientFor('SRI KRISHNA SWEETS PRIVATE LIMITED', clients)).toBe('sk');
    expect(clientFor('Double Horse Foods', clients)).toBe('dh');
    expect(clientFor('Salpido', clients)).toBeNull();      // two clients could be meant
    expect(clientFor('Someone Else', clients)).toBeNull();
    expect(clientFor('Pvt Ltd', clients)).toBeNull();
  });
  it('shows the client the dates and the money of each invoice, and hides an unchecked PO', () => {
    expect(clientRow(po({ needsCheck: true }), '2026-12-10')).toBeNull();
    expect(clientRow(po({}, null), '2026-11-29')).toMatchObject({ status: 'Delivery scheduled', invoices: [], invoiced: 0, pending: 0 });
    expect(clientRow(po({}, null), '2026-12-02')?.status).toBe('Invoice awaited');
    expect(clientRow(po({}, noGrn), '2026-12-02')).toMatchObject({ invoiced: 1100, grnValue: 0, invoices: [{ no: 'INV1', value: 1100, status: 'GRN awaited', grnValue: null }] });
    expect(clientRow(po(), '2026-12-31')?.invoices[0]).toMatchObject({ status: 'Payment due today', late: 0, pending: 1000 });
    expect(clientRow(po({}, { escalatedAt: 'x', receipts: [paid(400)] }), '2027-01-03')).toMatchObject({ poValue: 1200, invoiced: 1100, grnValue: 1000, received: 400, pending: 600, overdue: 600,
      invoices: [{ status: 'Overdue, escalated to Flipkart', late: 3, date: '2026-11-29', dueOn: '2026-12-31', payments: [{ date: '2026-12-20', amount: 400, utr: null }] }] });
    expect(clientRow(po({}, { receipts: [paid(900, true)] }), '2027-01-03')?.invoices[0]).toMatchObject({ status: 'Closed with a deduction', deducted: 100, late: 0 });
    const rows = [po(), po({}, { receipts: [paid(1000)] }), po({ cancelledAt: 'x' })].map((p) => clientRow(p, '2027-01-03')!);
    expect(clientTotals(rows)).toEqual({ pos: 2, poValue: 2400, invoiced: 2200, grnValue: 2000, received: 1000, pending: 1000, overdue: 1000 });
  });
});

describe('First Club beside Blinkit and Flipkart Minutes', () => {
  it('is a marketplace of its own, in the order the chooser shows', () => {
    expect(PLATFORM_KEYS).toEqual(['BLINKIT', 'FLIPKART', 'FIRSTCLUB']);
    expect(platformOf('FIRSTCLUB')).toBe('FIRSTCLUB');
    expect(PLATFORMS.FIRSTCLUB).toMatchObject({ name: 'First Club', days: 30, escalation: 'PORTAL' });
    expect(remindersFor(po({ platform: 'FIRSTCLUB' }), '2026-12-31')[0].line).toMatch(/^First Club, Brand FK1/);
  });
  it('says where an overdue payment is raised', () => {
    expect(raisedAt(PLATFORMS.BLINKIT.raise)).toBe('on the Blinkit Partners Biz portal');
    expect(raisedAt(PLATFORMS.FIRSTCLUB.raise)).toBe('with the First Club team');
  });
  it('keeps a client\'s rows to the marketplace it chose', () => {
    const rows = [po({ platform: 'BLINKIT' }), po({ platform: 'FIRSTCLUB' }), po()].map((p) => clientRow(p, '2027-01-03')!);
    expect(onPlatform(rows, 'FIRSTCLUB').map((r) => r.platform)).toEqual(['FIRSTCLUB']);
    expect(onPlatform(rows, 'nonsense')).toHaveLength(3);
    expect(onPlatform(rows, null)).toHaveLength(3);
    expect(clientTotals(onPlatform(rows, 'BLINKIT')).pos).toBe(1);
  });
});

describe('Blinkit POs beside Flipkart', () => {
  it('a PO from before Blinkit was added is Flipkart\'s', () => {
    expect([undefined, null, 'FLIPKART', 'BLINKIT', 'ZEPTO'].map(platformOf)).toEqual(['FLIPKART', 'FLIPKART', 'FLIPKART', 'BLINKIT', 'FLIPKART']);
    expect(PLATFORMS.BLINKIT).toMatchObject({ days: 30, escalation: 'PORTAL' });
  });
  it('names the marketplace in a reminder and to the client', () => {
    expect(remindersFor(po({ platform: 'BLINKIT' }), '2026-12-31')[0].line).toMatch(/^Blinkit, Brand FK1, invoice INV1: ₹1,000 was due today/);
    expect(remindersFor(po(), '2026-12-31')[0].line).toMatch(/^Flipkart, Brand FK1/);
    expect(clientRow(po({ platform: 'BLINKIT' }, { escalatedAt: 'x' }), '2027-01-03')).toMatchObject({ platform: 'BLINKIT', invoices: [{ status: 'Overdue, escalated to Blinkit' }] });
    expect(clientRow(po(), '2027-01-03')?.platform).toBe('FLIPKART');
  });
  it('takes a Blinkit PO from a mail with its payment terms, and no other company\'s', () => {
    const x = { issued_by: 'BLINKIT', po_number: '8525210099483', po_date: '2026-12-21', expiry_date: '2026-12-28', payment_terms_days: 30, brand: 'SRI KRISHNA SWEETS PRIVATE LIMITED', delivery_location: 'BCPL - Chennai C5 Feeder Warehouse', total_value: 35450.4, total_units: 216, file_name: '8525210099483_20261221_060918.pdf', lines: [] };
    const got = acceptPos({ purchase_orders: [x, { ...x, po_number: '2883810070802', payment_terms_days: 0.5 }, { ...x, po_number: '111122223333', issued_by: 'ZEPTO' }, { ...x, po_number: 'FK77881', issued_by: 'FLIPKART', payment_terms_days: null }] });
    expect(got.map((g) => [g.platform, g.poNo, g.paymentDays])).toEqual([['BLINKIT', '8525210099483', 30], ['BLINKIT', '2883810070802', null], ['FLIPKART', 'FK77881', null]]);
    expect(got[0]).toMatchObject({ value: 35450.4, units: 216, expiryDate: '2026-12-28' });
    expect(mayHoldPo({ subject: 'Fw: PO_BCPL - Chennai C5 Feeder Warehouse_CHENNAI', body: 'Kindly Download PO Attachment present in the mail.', files: [] })).toBe(true);
  });
});

describe('where a PO opens', () => {
  const sk = PO_CLIENT_IDS[0];
  it('opens on the client page when that client has the tab', () => {
    expect(poLink({ id: 'p1', clientId: sk })).toBe(`/clients/${sk}?tab=pos&po=p1`);
  });
  it('opens on the page of all POs when it has no client, or one without the tab', () => {
    expect(poLink({ id: 'p1', clientId: null })).toBe('/flipkart-pos?po=p1');
    expect(poLink({ id: 'p1', clientId: 'someone-else' })).toBe('/flipkart-pos?po=p1');
  });
  it('sends a list to the client page only when every PO is that client\'s', () => {
    expect(posLink([{ id: 'a', clientId: sk }, { id: 'b', clientId: sk }])).toBe(`/clients/${sk}?tab=pos`);
    expect(posLink([{ id: 'a', clientId: sk }, { id: 'b', clientId: null }])).toBe('/flipkart-pos');
    expect(posLink([{ id: 'a', clientId: sk }])).toBe(`/clients/${sk}?tab=pos&po=a`);
    expect(posLink([])).toBe('/flipkart-pos');
  });
});
