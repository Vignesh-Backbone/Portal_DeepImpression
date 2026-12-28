import { describe, expect, it } from 'vitest';
import { acceptPortal, layPortal, type PoState, type PortalFound } from './portalRules';

let n = 0;
const id = () => `id${++n}`;
const po = (poNo: string, more: Partial<PoState> = {}): PoState => ({ id: `db-${poNo}`, poNo, platform: 'BLINKIT', poDate: '2026-12-01', paymentDays: 30, needsCheck: false, cancelled: false, invoices: [], ...more });
const found = (f: Partial<PortalFound>): PortalFound => ({ pos: [], supplies: [], payments: [], ...f });
const supply = (poNo: string, s: Partial<PortalFound['supplies'][number]> = {}) => ({ poNo, invoiceNo: null, invoiceDate: null, invoiceValue: null, units: null, grnNo: null, grnDate: null, grnValue: null, file: null, ...s });
const pay = (p: Partial<PortalFound['payments'][number]>) => ({ poNo: null, invoiceNo: null, date: null, amount: null, utr: null, file: null, ...p });
const TODAY = '2026-12-28';

describe('acceptPortal', () => {
  it('keeps only real PO numbers, days and amounts, from Claude or sent back by the page', () => {
    const a = acceptPortal({ purchase_orders: [{ issued_by: 'BLINKIT', po_number: ' 5233 6010024103 ', po_date: '2026-12-21', total_value: 66925.2, payment_terms_days: 30 }, { issued_by: 'OTHER', po_number: 'Z123456' }, { issued_by: 'BLINKIT', po_number: 'none' }],
      supplies: [{ po_number: '52336010024103', invoice_number: ' SKS/1 ', invoice_date: '21-12-2026', invoice_value: -5, grn_date: '2026-12-26', grn_value: 66000 }, { po_number: '' }],
      payments: [{ invoice_number: 'SKS/1', payment_date: '2027-01-20', amount: 66000, utr: 'N123' }, { amount: 5 }] });
    expect(a.pos).toHaveLength(1);
    expect(a.pos[0]).toMatchObject({ poNo: '52336010024103', platform: 'BLINKIT', value: 66925.2, paymentDays: 30 });
    expect(a.supplies).toEqual([supply('52336010024103', { invoiceNo: 'SKS/1', grnDate: '2026-12-26', grnValue: 66000 })]);
    expect(a.payments).toHaveLength(1);
    expect(acceptPortal(JSON.parse(JSON.stringify(a)))).toEqual(a);   // the page sends the same list back to save
    expect(acceptPortal(null)).toEqual({ pos: [], supplies: [], payments: [] });
  });
});

describe('layPortal', () => {
  it('adds a PO, its invoice, the GRN with the due date and the payment, in one upload', () => {
    const f = found({ pos: [{ platform: 'BLINKIT', poNo: 'P100', poDate: '2026-11-01', expiryDate: null, paymentDays: null, brand: 'Sri Krishna Sweets', location: null, value: 1000, units: 10, file: 'po.csv' }],
      supplies: [supply('P100', { invoiceNo: 'INV-1', invoiceDate: '2026-11-03', invoiceValue: 1000, grnNo: 'G1', grnDate: '2026-11-05', grnValue: 950 })],
      payments: [pay({ invoiceNo: 'inv-1', date: '2026-12-05', amount: 950, utr: 'U1' })] });
    const r = layPortal([], f, TODAY, 'Afaq', id);
    expect(r.steps.map((s) => [s.kind, s.ok])).toEqual([['PO', true], ['INVOICE', true], ['GRN', true], ['PAYMENT', true]]);
    const p = r.changed[0];
    expect(p).toMatchObject({ id: null, poNo: 'P100', paymentDays: 30 });
    expect(p.invoices[0]).toMatchObject({ no: 'INV-1', value: 1000, dueOn: '2026-12-05', grn: { date: '2026-11-05', value: 950, no: 'G1' } });
    expect(p.invoices[0].receipts).toMatchObject([{ amount: 950, utr: 'U1', date: '2026-12-05' }]);
  });

  it('adds nothing twice: uploading the same file again changes nothing', () => {
    const f = found({ pos: [{ platform: 'BLINKIT', poNo: 'P100', poDate: '2026-11-01', expiryDate: null, paymentDays: null, brand: null, location: null, value: 1000, units: null, file: null }],
      supplies: [supply('P100', { invoiceNo: 'INV-1', invoiceDate: '2026-11-03', invoiceValue: 1000, grnDate: '2026-11-05', grnValue: 950 })], payments: [pay({ poNo: 'P100', date: '2026-12-05', amount: 950 })] });
    const first = layPortal([], f, TODAY, 'Afaq', id);
    const again = layPortal(first.changed.map((p) => ({ ...p, id: 'db' })), f, TODAY, 'Afaq', id);
    expect(again.changed).toEqual([]);
    expect(again.steps.filter((s) => s.ok)).toEqual([]);
    expect(again.steps.map((s) => s.why)).toEqual(['Already in the tracker', 'Already in the tracker', 'Already in the tracker']);
  });

  it('does not change what it was given', () => {
    const before = [po('P1')], copy = JSON.stringify(before);
    layPortal(before, found({ supplies: [supply('P1', { invoiceNo: 'A', invoiceDate: '2026-12-02', invoiceValue: 10 })] }), TODAY, 'Afaq', id);
    expect(JSON.stringify(before)).toBe(copy);
  });

  it('refuses what a person could not type in, with the reason', () => {
    const inv = { id: 'i1', no: 'A', date: '2026-12-10', value: 500, units: null, grn: { date: '2026-12-12', no: null, value: 500, units: null, by: 'x', at: '' }, dueOn: '2027-01-11', receipts: [], escalatedAt: null, escalation: null, by: 'x', at: '' };
    const r = layPortal([po('P1', { invoices: [inv] }), po('P2', { cancelled: true })], found({
      supplies: [supply('P9', { invoiceNo: 'X', invoiceDate: '2026-12-02', invoiceValue: 10 }), supply('P2', { invoiceNo: 'X', invoiceDate: '2026-12-02', invoiceValue: 10 }), supply('P1', { invoiceNo: 'B', invoiceDate: '2026-11-20', invoiceValue: 10 }),
        supply('P1', { invoiceNo: 'C', invoiceDate: '2026-12-20', invoiceValue: 10, grnDate: '2026-12-19', grnValue: 10 }), supply('P1', { invoiceNo: 'A', grnDate: '2026-12-14', grnValue: 400 }), supply('P1', { grnDate: '2026-12-14', grnValue: 400 })],
      payments: [pay({ invoiceNo: 'A', date: '2026-12-20', amount: 900 }), pay({ invoiceNo: 'ZZ', date: '2026-12-20', amount: 10 }), pay({ invoiceNo: 'C', date: '2026-12-21', amount: 5 }), pay({ poNo: 'P1', date: '2026-12-29', amount: 100 }), pay({ poNo: 'P1', date: '2026-12-22', amount: 100 })],
    }), TODAY, 'Afaq', id);
    const why = r.steps.filter((s) => !s.ok).map((s) => s.why);
    expect(why).toEqual([
      'The invoice date is before the PO date (2026-12-01)', 'PO P9 is not in the tracker: upload the PO first', 'This PO is cancelled',
      'This invoice already has a GRN (2026-12-12, ₹500): correct it by hand if the file is right', 'The file gives no invoice number and the PO has more than one invoice it could be: add this GRN by hand', 'The GRN date is before the invoice date (2026-12-20)',
      'It is more than the ₹500 pending on the invoice', 'Invoice ZZ is not in the tracker', 'This invoice has no GRN yet: add the GRN first', 'The payment date is in the future',
    ]);
    // invoice C was still added (its GRN was not), and the one clean payment went on the only invoice waiting for money
    expect(r.steps.filter((s) => s.ok).map((s) => s.kind)).toEqual(['INVOICE', 'PAYMENT']);
    expect(r.changed[0].invoices.find((i) => i.no === 'A')!.receipts).toMatchObject([{ amount: 100, date: '2026-12-22' }]);
  });

  it('puts a GRN with no invoice number on the one invoice still waiting, and says when a PO gets checked by the save', () => {
    const inv = { id: 'i1', no: 'A', date: '2026-12-10', value: 500, units: null, grn: null, dueOn: null, receipts: [], escalatedAt: null, escalation: null, by: 'x', at: '' };
    const r = layPortal([po('P1', { invoices: [inv], needsCheck: true })], found({ supplies: [supply('P1', { grnNo: 'G7', grnDate: '2026-12-13', grnValue: 480 })] }), TODAY, 'Afaq', id);
    expect(r.steps).toMatchObject([{ kind: 'GRN', ok: true, invoiceId: 'i1', why: 'This PO was still to be checked: saving marks it checked' }]);
    expect(r.changed[0].invoices[0]).toMatchObject({ dueOn: '2027-01-12', grn: { value: 480 } });
  });
});
