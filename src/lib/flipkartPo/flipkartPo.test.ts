import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('./server', () => ({}));
vi.mock('@/lib/retail/server', () => ({ json: (v: unknown) => v }));
import { byMonth, cleanPoNo, daysLate, dueDate, escalationMail, moneyOf, reminderFor, stageOf, summary, type Grn, type PoFacts, type Receipt } from './rules';
import { acceptPos, mayHoldPo } from './mail';

const grn: Grn = { date: '2026-12-01', no: 'G1', value: 1000, units: 10, by: 'A', at: '' };
const paid = (amount: number, settles = false): Receipt => ({ id: 'r', date: '2026-12-20', amount, utr: null, note: null, settles, by: 'A', at: '' });
const po = (x: Partial<PoFacts> = {}) => ({ id: '1', poNo: 'FK1', brandName: 'Brand', poDate: '2026-11-25', needsCheck: false, deliveryDate: '2026-11-30', grn, dueOn: '2026-12-31', value: 1200, receipts: [], escalatedAt: null, cancelledAt: null, ...x });

describe('Flipkart PO rules', () => {
  it('payment is due 30 days after the GRN, across months and years', () => {
    expect(dueDate('2026-12-01')).toBe('2026-12-31');
    expect(dueDate('2026-12-22')).toBe('2027-01-21');
    expect(dueDate('2027-01-31')).toBe('2027-03-02');
  });
  it('walks from the PO to the payment', () => {
    const early = { grn: null, dueOn: null };
    expect(stageOf(po({ ...early, needsCheck: true }), '2026-12-01')).toBe('CHECK');
    expect(stageOf(po({ ...early, deliveryDate: null }), '2026-12-01')).toBe('DELIVERY');
    expect(stageOf(po(early), '2026-12-01')).toBe('GRN');
    expect(stageOf(po(), '2026-12-30')).toBe('PAYMENT');
    expect(stageOf(po(), '2026-12-31')).toBe('DUE');
    expect(stageOf(po(), '2027-01-01')).toBe('DUE');
    expect(stageOf(po(), '2027-01-02')).toBe('ESCALATE');
    expect(stageOf(po({ escalatedAt: 'x' }), '2027-01-02')).toBe('ESCALATED');
    expect(stageOf(po({ escalatedAt: 'x', receipts: [paid(1000)] }), '2027-01-02')).toBe('PAID');
    expect(stageOf(po({ cancelledAt: 'x' }), '2027-01-02')).toBe('CANCELLED');
  });
  it('a part payment leaves the rest pending unless it closes the PO', () => {
    expect(moneyOf(po({ receipts: [paid(900)] }))).toEqual({ payable: 1000, paid: 900, outstanding: 100, deducted: 0 });
    expect(moneyOf(po({ receipts: [paid(900, true)] }))).toEqual({ payable: 1000, paid: 900, outstanding: 0, deducted: 100 });
  });
  it('reminds on the due date and the day after, then asks to escalate, then chases weekly', () => {
    const key = (d: string, x = {}) => reminderFor(po(x), d)?.key ?? null;
    expect(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((d) => key(d))).toEqual([null, 'due', 'due', 'escalate']);
    expect(key('2027-01-07', { escalatedAt: 'x' })).toBe('chase');
    expect(key('2027-01-08', { escalatedAt: 'x' })).toBeNull();
    expect(key('2027-01-02', { receipts: [paid(1000)] })).toBeNull();
    expect(key('2026-11-30', { grn: null, dueOn: null })).toBeNull();
    expect(key('2026-12-01', { grn: null, dueOn: null })).toBe('grn');
  });
  it('adds up the dashboard', () => {
    const list = [po(), po({ dueOn: '2026-12-10' }), po({ receipts: [paid(1000)] }), po({ grn: null, dueOn: null, deliveryDate: null }), po({ cancelledAt: 'x' })];
    expect(summary(list, '2026-12-26')).toEqual({ open: 3, openValue: 3200, delivery: 1, grn: 0, outstanding: 2000, dueSoon: 1000, overdue: 1000, overdueCount: 1, received: 1000 });
    expect(byMonth(list)).toEqual([{ month: '2026-11', pos: 4, ordered: 4800, grn: 3000, paid: 1000, outstanding: 2000 }]);
    expect(daysLate('2026-12-31', '2027-01-02')).toBe(2);
  });
  it('writes the escalation with the amount pending and nothing unescaped', () => {
    const m = escalationMail({ ...po({ receipts: [paid(400)] }), brandName: 'A <b>', location: null, paymentDays: 30 }, '2027-01-02');
    expect(m.subject).toContain('₹600');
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

import { brandKey, clientFor, clientRow, clientTotals } from './rules';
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
  it('shows the client the dates and the money, and hides an unchecked PO', () => {
    expect(clientRow(po({ needsCheck: true }), '2026-12-10')).toBeNull();
    expect(clientRow(po({ grn: null, dueOn: null }), '2026-11-29')).toMatchObject({ status: 'Delivery scheduled', grnValue: null, pending: 0 });
    expect(clientRow(po({ grn: null, dueOn: null }), '2026-12-02')?.status).toBe('Delivered, GRN awaited');
    expect(clientRow(po(), '2026-12-31')).toMatchObject({ status: 'Payment due today', late: 0, pending: 1000 });
    expect(clientRow(po({ escalatedAt: 'x', receipts: [paid(400)] }), '2027-01-03')).toMatchObject({
      status: 'Overdue, escalated to Flipkart', late: 3, poValue: 1200, grnValue: 1000, dueOn: '2026-12-31', received: 400, pending: 600, payments: [{ date: '2026-12-20', amount: 400, utr: null }] });
    expect(clientRow(po({ receipts: [paid(900, true)] }), '2027-01-03')).toMatchObject({ status: 'Closed with a deduction', deducted: 100, late: 0 });
    const rows = [po(), po({ receipts: [paid(1000)] }), po({ cancelledAt: 'x' })].map((p) => clientRow(p, '2027-01-03')!);
    expect(clientTotals(rows)).toEqual({ pos: 2, poValue: 2400, grnValue: 2000, received: 1000, pending: 1000, overdue: 1000 });
  });
});
