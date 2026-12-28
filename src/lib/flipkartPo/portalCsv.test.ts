import { describe, expect, it } from 'vitest';
import { blinkitExport, istDay, mergeFound } from './portalCsv';
import { acceptPortal, layPortal } from './portalRules';
import { moneyOf } from './rules';

const poRow = (po: string, item: string, state: string, ordered: string, received: string, amount: string) => ({ po_number: po, facility_name: 'Chennai C5 - Feeder Warehouse', manufacturer_name: 'Sri Krishna Sweets Private Limited', vendor_name: 'SKS',
  order_date: '2026-10-14 00:00:00 +0000 UTC', appointment_date: '2026-10-17 20:00:00 +0000 UTC', expiry_date: '2026-10-21 18:29:59 +0000 UTC', po_state: state, item_id: item, name: 'Kaju Roll(Box)', uom_text: '150 g', units_ordered: ordered, total_grn_quantity: received, landing_rate: '337.5', total_amount: amount });
const invRow = (id: string, po: string, more: Record<string, string> = {}) => ({ invoice_id: id, invoice_date: '2026-10-17', po_number: po, due_status: 'Not Yet Due', invoice_amount_after_tax: '', grn_date: '2026-10-18', total_grn_amount: '16716.0', total_grn_quantity: '120', tds_amount: '0', payment_date: '', payment_amount: '', utr_number: '', ...more });

describe('Blinkit portal exports', () => {
  it('reads the day in India from the portal\'s UTC times', () => {
    expect(istDay('2026-10-17 11:00:00 +0000 UTC')).toBe('2026-10-17');
    expect(istDay('2026-10-21 18:29:59 +0000 UTC')).toBe('2026-10-21');
    expect(istDay('2026-10-17 20:00:00 +0000 UTC')).toBe('2026-10-18');
    expect(istDay('2026-12-24 00:00:00+00:00')).toBe('2026-12-24');
    expect(istDay('2026-12-27')).toBe('2026-12-27');
    expect(istDay('')).toBeNull();
  });

  it('makes one PO from its product rows, and marks one that expired with nothing received', () => {
    const f = blinkitExport('po.csv', [poRow('100200300', '1', 'Expired', '24', '24', '8100'), poRow('100200300', '2', 'Expired', '48', '40', '14364'), poRow('999888777', '1', 'Expired', '12', '0', '4050'), poRow('bad', '1', 'Expired', '1', '0', '1')])!;
    expect(f.pos).toHaveLength(2);
    expect(f.pos[0]).toMatchObject({ platform: 'BLINKIT', poNo: '100200300', poDate: '2026-10-14', expiryDate: '2026-10-21', deliveryDate: '2026-10-18', value: 22464, units: 72, expired: false, location: 'Chennai C5 - Feeder Warehouse' });
    expect(f.pos[0].lines).toHaveLength(2);
    expect(f.pos[1]).toMatchObject({ poNo: '999888777', expired: true });
  });

  it('reads invoices, GRNs and payments, takes what two files share once, and closes a paid invoice less TDS', () => {
    const paid = invRow('35199065', '100200300', { due_status: 'Paid', invoice_amount_after_tax: '16715.9', tds_amount: '15.92', payment_date: '2026-11-12 00:00:00+00:00', payment_amount: '16699.98', utr_number: 'HDFC1' });
    const grn = blinkitExport('grn.csv', [invRow('35199210', '100200300'), paid])!, pay = blinkitExport('pay.csv', [paid])!;
    const po = blinkitExport('po.csv', [poRow('100200300', '1', 'Expired', '240', '240', '33432')])!;
    const found = acceptPortal(JSON.parse(JSON.stringify(mergeFound([po, grn, pay]))));
    expect([found.pos.length, found.supplies.length, found.payments.length]).toEqual([1, 2, 1]);
    let n = 0;
    const r = layPortal([], found, '2026-12-28', 'Afaq', () => `i${++n}`);
    expect(r.steps.every((s) => s.ok)).toBe(true);
    const [draft, done] = r.changed[0].invoices.sort((a, b) => a.no.localeCompare(b.no)).reverse();
    expect(draft).toMatchObject({ no: '35199210', value: 16716, dueOn: '2026-11-17' });
    expect(moneyOf(done)).toMatchObject({ paid: 16699.98, outstanding: 0 });
    expect(done.receipts[0]).toMatchObject({ utr: 'HDFC1', date: '2026-11-12', settles: true });
    expect(r.changed[0].deliveryDate).toBe('2026-10-18');
  });

  it('leaves any other sheet to be read another way', () => {
    expect(blinkitExport('x.csv', [{ a: 1 }])).toBeNull();
    expect(blinkitExport('x.csv', [])).toBeNull();
  });
});
