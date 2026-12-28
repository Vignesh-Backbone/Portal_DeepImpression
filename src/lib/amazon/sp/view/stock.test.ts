import { describe, it, expect } from 'vitest';
import { caseKey, plainWhy, reimburseOf, stockOf } from './stock';
import { parseLedger, parseReimbursements, parseTsv } from '../pull/parse';
import { ledgerMonths, planJobs, reportRequest, SP_SPEC_BY_KEY } from '../pull/specs';

const st = (sku: string, asin: string, fulfillable: number, o: Partial<{ unsellable: number; reserved: number; inbound: number }> = {}) => ({ sku, asin, fulfillable, unsellable: 0, reserved: 0, inbound: 0, ...o });
const li = (sku: string, asin: string, fba: boolean, mfnQty: number | null = null, name: string | null = null) => ({ sku, asin, name, mfnQty, fba });

describe('stock against sales', () => {
  const sold = new Map([['A1', 300], ['A2', 30], ['A3', 60], ['A5', 15], ['A6', 90]]);
  const s = stockOf(
    [st('S1', 'A1', 100, { inbound: 500, reserved: 20 }), st('S2', 'A2', 400, { unsellable: 7 }), st('S4', 'A4', 50), st('S6a', 'A6', 60), st('S6b', 'A6', 90)],
    [li('S1', 'A1', true, null, 'Banana chips 400g'), li('S2', 'A2', true), li('S3', 'A3', true), li('S4', 'A4', true), li('S5', 'A5', false, 40), li('S7', 'A7', true), li('S8', 'A8', false, 0)],
    sold, 30, new Map([['S1', 120], ['S2', 80]]),
  );
  const line = (k: string) => s.lines.find((l) => l.key === k)!;

  it('works out the days of stock left at the pace of these days', () => {
    expect(line('A1')).toMatchObject({ sellable: 100, inbound: 500, perDay: 10, daysLeft: 10, state: 'low', name: 'Banana chips 400g' });
    expect(line('A2')).toMatchObject({ perDay: 1, daysLeft: 400, state: 'high', unsellable: 7 });
    expect(line('A4')).toMatchObject({ sold: 0, daysLeft: null, state: 'idle' });
    expect(stockOf([st('S9', 'A9', 0, { unsellable: 4 })], [], new Map(), 30).lines[0].state).toBe('idle'); // nothing to sell and no sales is not "enough"
    expect(line('A6')).toMatchObject({ sellable: 150, skus: ['S6a', 'S6b'], daysLeft: 50, state: 'ok' }); // two SKUs of one product add up
  });

  it('calls a product that sold but has nothing at Amazon out of stock, and judges a self-shipped one on its listed quantity', () => {
    expect(line('A3')).toMatchObject({ place: 'Amazon', sellable: 0, state: 'out' });
    expect(line('A5')).toMatchObject({ place: 'Self-shipped', sellable: 40, daysLeft: 80, state: 'ok' });
    expect(s.lines.map((l) => l.key)).not.toContain('A7'); // listed, never sold, no stock: nothing to say
    expect(s.lines.map((l) => l.key)).not.toContain('A8');
    expect(s.lines[0].key).toBe('A3'); // what needs stock first comes first
    expect(s.lines[1].key).toBe('A1');
  });

  it('adds up only what Amazon holds, and values it where a cost is known', () => {
    expect(s).toMatchObject({ sellable: 700, inbound: 500, reserved: 20, unsellable: 7, own: 40, out: 1, low: 1, high: 1 });
    expect(s.value).toBe(100 * 120 + 400 * 80);
    expect(s.unitsWithCost).toBe(500);
    expect(stockOf([st('S1', 'A1', 10)], [], new Map(), 30).value).toBeNull();
  });
});

describe('reimbursements', () => {
  it('puts Amazon codes in plain words', () => {
    expect(plainWhy('WAREHOUSE_LOST')).toBe("Lost in Amazon's warehouse");
    expect(plainWhy('Lost_Warehouse')).toBe("Lost in Amazon's warehouse");
    expect(plainWhy('Damaged_Warehouse')).toBe("Damaged in Amazon's warehouse");
    expect(plainWhy('MISSING_FROM_INBOUND')).toBe('Lost on the way into Amazon');
    expect(plainWhy('Lost_Inbound')).toBe('Lost on the way into Amazon');
    expect(plainWhy('CustomerReturn')).toBe('Customer refunded, item not returned in sellable condition');
    expect(plainWhy('REVERSAL_REIMBURSEMENT')).toBe('Customer refunded, item not returned in sellable condition');
    expect(plainWhy('Reimbursement_Reversal')).toBe('Reimbursement taken back by Amazon');
    expect(plainWhy('COMPENSATED_CLAWBACK')).toBe('Reimbursement taken back by Amazon');
    expect(plainWhy('Reimbursement for Lost packages')).toBe('Lost in delivery to a customer');
    expect(plainWhy('FREE_REPLACEMENT_REFUND_ITEMS')).toBe('Replacement sent to a customer');
    expect(plainWhy('Some_New_Code')).toBe('Some new code');
    expect(plainWhy('')).toBe('Other');
  });

  const c = (date: string, reason: string, sku: string, amount: number, qtyCash: number, qtyStock = 0) => ({ date, reimbursementId: `R${date}${sku}`, caseId: null, orderId: null, reason, sku, asin: null, amount, qtyCash, qtyStock, qty: qtyCash + qtyStock });
  it('sets units lost or damaged against those found, paid for or replaced', () => {
    const cases = [c('2026-12-10', 'Lost_Warehouse', 'S1', 900, 3), c('2026-12-12', 'Damaged_Warehouse', 'S2', 0, 0, 2), c('2026-12-14', 'CustomerReturn', 'S1', 250, 1)];
    const older = c('2026-11-20', 'Lost_Warehouse', 'S3', 400, 9);
    const r = reimburseOf(
      [{ sku: 'S1', description: 'WAREHOUSE_LOST', amount: 900 }, { sku: 'S1', description: 'COMPENSATED_CLAWBACK', amount: -300 }, { sku: 'S9', description: 'WAREHOUSE_DAMAGE', amount: 120.5 }],
      cases,
      [{ month: '2026-11', sku: 'S1', asin: 'A1', lost: 4, found: 1, damaged: 0, disposed: 0 }, { month: '2026-12', sku: 'S1', asin: 'A1', lost: 6, found: 0, damaged: 1, disposed: 0 },
        { month: '2026-12', sku: 'S2', asin: 'A2', lost: 0, found: 0, damaged: 2, disposed: 5 }, { month: '2026-12', sku: 'S3', asin: 'A3', lost: 2, found: 3, damaged: 0, disposed: 0 }],
      [...cases, older],
    );
    expect(r.paid).toBe(720.5);
    expect(r.paidBy[0]).toEqual({ name: "Lost in Amazon's warehouse", amount: 900 });
    expect(r.paidBy.find((p) => p.name === 'Reimbursement taken back by Amazon')!.amount).toBe(-300);
    expect(r).toMatchObject({ approved: 1150, unitsCash: 4, unitsStock: 2 });
    expect(r.cases[0].date).toBe('2026-12-14'); // newest first, only the period's own
    expect(r.cases).toHaveLength(3);
    // S1: 10 lost, 1 found, 1 damaged = 10 gone; 3 paid for as lost (the customer-return one does not count) -> 7 open
    expect(r.missing.find((m) => m.sku === 'S1')).toMatchObject({ lost: 10, found: 1, damaged: 1, settled: 3, open: 7 });
    expect(r.missing.find((m) => m.sku === 'S2')).toMatchObject({ damaged: 2, settled: 2, open: 0 });
    // S3: more found than lost, and an older payment: never negative, never more settled than went missing
    expect(r.missing.find((m) => m.sku === 'S3')).toMatchObject({ settled: 0, open: 0 });
    expect(r).toMatchObject({ lost: 12, found: 4, damaged: 3, settled: 5, open: 7, gone: 12 }); // S3's extra found unit does not cancel S1's losses
    expect(r.missing[0].sku).toBe('S1');
  });
});

describe('reimbursements won on a claim', () => {
  const c = (caseId: string | null, amount: number, qty: number) => ({ date: '2026-12-10', reimbursementId: `R${amount}`, caseId, orderId: null, reason: 'Lost_Warehouse', sku: 'S1', asin: null, amount, qtyCash: qty, qtyStock: 0, qty });
  it('counts every reimbursement that carries Amazon\'s case number, and names the case when Desk has it', () => {
    const raised = new Map([[caseKey('Case 150-1234567'), { subject: 'Lost units', by: 'Waseem' }]]);
    const r = reimburseOf([], [c('1501234567', 900, 3), c('1509999999', 400, 1), c(null, 250, 1), c('', 50, 1)], [], undefined, raised);
    expect(r.won).toEqual({ count: 2, amount: 1300, units: 4 });
    expect(r.cases.find((x) => x.amount === 900)!.won).toEqual({ subject: 'Lost units', by: 'Waseem' });
    expect(r.cases.find((x) => x.amount === 400)!.won).toEqual({ subject: null, by: null });
    // paid by Amazon by itself (no case number, or not a real one): not a win
    expect(reimburseOf([], [c(null, 250, 1), c('12', 5, 1)], [], undefined, new Map([['12', { subject: 'y', by: null }]])).won.count).toBe(0);
    // money Amazon took back on a claim comes off the total
    expect(reimburseOf([], [c('1501234567', 900, 3), c('1507777777', -300, 0)], []).won.amount).toBe(600);
  });
});

describe('the two reports behind it', () => {
  const tsv = (...lines: string[][]) => lines.map((l) => l.join('\t')).join('\r\n');
  it('reads Amazon\'s reimbursements list', () => {
    const rows = parseReimbursements(parseTsv(tsv(
      ['approval-date', 'reimbursement-id', 'case-id', 'amazon-order-id', 'reason', 'sku', 'fnsku', 'asin', 'product-name', 'condition', 'currency-unit', 'amount-per-unit', 'amount-total', 'quantity-reimbursed-cash', 'quantity-reimbursed-inventory', 'quantity-reimbursed-total'],
      ['2026-12-10T08:15:00+00:00', '9001', '', '', 'Lost_Warehouse', 'S1', 'X001', 'A1', 'Chips', 'Sellable', 'INR', '300.00', '900.00', '3', '0', '3'],
      ['2026-12-12T00:00:00+00:00', '9002', '1234567', '402-1', 'Damaged_Warehouse', 'S2', 'X002', 'A2', 'Mix', 'Sellable', 'INR', '0', '0', '0', '2', '2'],
      ['', '9003', '', '', 'Lost_Warehouse', 'S3', '', '', '', '', 'INR', '1', '1', '1', '0', '1'],
    )));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: '2026-12-10', reimbursementId: '9001', caseId: null, reason: 'Lost_Warehouse', sku: 'S1', amount: 900, qtyCash: 3, qtyStock: 0, qty: 3, currency: 'INR' });
    expect(rows[1]).toMatchObject({ caseId: '1234567', orderId: '402-1', qtyStock: 2 });
  });

  it('adds a month of the stock ledger up per product, from a file with tabs or with commas and quotes', () => {
    const head = ['Date', 'FNSKU', 'ASIN', 'MSKU', 'Title', 'Disposition', 'Starting Warehouse Balance', 'Receipts', 'Customer Shipments', 'Found', 'Lost', 'Damaged', 'Disposed', 'Ending Warehouse Balance', 'Location'];
    const lines = [
      ['12/01/2026', 'X1', 'A1', 'S1', 'Chips, 400g "family"', 'SELLABLE', '100', '0', '-5', '0', '-2', '0', '0', '93', 'IN'],
      ['12/02/2026', 'X1', 'A1', 'S1', 'Chips, 400g "family"', 'SELLABLE', '93', '0', '-4', '1', '-1', '-1', '0', '88', 'IN'],
      ['12/02/2026', 'X1', 'A1', 'S1', 'Chips, 400g "family"', 'DEFECTIVE', '0', '0', '0', '0', '0', '1', '-3', '0', 'IN'],
      ['12/02/2026', 'X2', 'A2', 'S2', 'Mix', 'SELLABLE', '10', '0', '-1', '0', '0', '0', '0', '9', 'IN'],
    ];
    const want = [{ month: '2026-12', sku: 'S1', asin: 'A1', lost: 3, found: 1, damaged: 1, disposed: 3 }]; // the damaged unit is counted once, where it left the sellable pile
    expect(parseLedger(parseTsv(tsv(head, ...lines)), '2026-12')).toEqual(want);
    const q = (l: string[]) => l.map((v) => `"${v.replace(/"/g, '""')}"`).join(',');
    // what Amazon really sends: tabs, with every value in quotes
    expect(parseLedger(parseTsv([head, ...lines].map((l) => l.map((v) => `"${v.replace(/"/g, '""')}"`).join('\t')).join('\n')), '2026-12')).toEqual(want);
    expect(parseLedger(parseTsv([head, ...lines].map(q).join('\n')), '2026-12')).toEqual(want);
  });

  it('asks for 90 days of reimbursements and the ledger month by month, every day', () => {
    expect(ledgerMonths('2026-12-26', 3)).toEqual([{ startDate: '2026-12-01', endDate: '2026-12-26' }, { startDate: '2026-11-01', endDate: '2026-11-30' }, { startDate: '2026-10-01', endDate: '2026-10-31' }]);
    expect(ledgerMonths('2027-01-01', 2)).toEqual([{ startDate: '2027-01-01', endDate: '2027-01-01' }, { startDate: '2026-12-01', endDate: '2026-12-31' }]);
    const daily = planJobs('seller', '2026-12-26', 'daily');
    expect(daily.find((j) => j.specKey === 'reimbursements')).toEqual({ specKey: 'reimbursements', startDate: '2026-09-28', endDate: '2026-12-26' });
    expect(daily.filter((j) => j.specKey === 'stock_ledger')).toHaveLength(2);
    expect(planJobs('seller', '2026-12-26', 'backfill').filter((j) => j.specKey === 'stock_ledger')).toHaveLength(3);
    expect(planJobs('vendor', '2026-12-26', 'daily').some((j) => j.specKey === 'reimbursements' || j.specKey === 'stock_ledger')).toBe(false);
    const body = reportRequest(SP_SPEC_BY_KEY.get('stock_ledger')!, 'A21TJRUUN4KGV', '2026-11-01', '2026-11-30', false, new Date('2026-12-27T06:00:00Z'));
    expect(body).toMatchObject({ reportType: 'GET_LEDGER_SUMMARY_VIEW_DATA', dataStartTime: '2026-11-01T00:00:00Z', dataEndTime: '2026-11-30T23:59:59Z', reportOptions: { aggregateByLocation: 'COUNTRY', aggregatedByTimePeriod: 'DAILY' } });
  });
});
