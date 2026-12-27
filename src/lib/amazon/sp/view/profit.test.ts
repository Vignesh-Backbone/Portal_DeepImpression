import { describe, it, expect } from 'vitest';
import { bucketOf, profitOf, readCost, type PayLine } from './profit';

const L = (txType: string, amountType: string, description: string, amount: number, sku: string | null = 'S1', qty = 0): PayLine => ({ txType, amountType, description, amount, sku, qty });

describe('profit from Amazon payouts', () => {
  it('puts each kind of payout line under one head (names seen in the real statements)', () => {
    const b = (t: string, a: string, d: string) => bucketOf({ txType: t, amountType: a, description: d });
    expect(b('Order', 'ItemPrice', 'Principal')).toBe('sales');
    expect(b('Refund', 'ItemPrice', 'Principal')).toBe('refunds');
    expect(b('Order', 'ItemPrice', 'Product Tax')).toBe('tax');
    expect(b('Order', 'ItemPrice', 'Shipping')).toBe('shipping');
    expect(b('Order', 'ItemPrice', 'Shipping tax')).toBe('tax');
    expect(b('Order', 'Promotion', 'Shipping discount')).toBe('promotions');
    expect(b('Order', 'Promotion', 'Product tax discount')).toBe('tax');
    expect(b('Order', 'ItemTCS', 'TCS-IGST')).toBe('tax');
    expect(b('Order', 'ItemTDS', 'TDS (Section 194-O)')).toBe('tax');
    expect(b('Order', 'ItemWithheldTax', 'MarketplaceFacilitatorTax-Principal')).toBe('tax');
    expect(b('Order', 'ItemFees', 'Commission IGST')).toBe('selling');
    expect(b('Order', 'ItemFees', 'Fixed closing fee')).toBe('selling');
    expect(b('Refund', 'ItemFees', 'Refund commission')).toBe('selling');
    expect(b('Order', 'ItemFees', 'FBA Weight Handling Fee SGST')).toBe('fulfilment');
    expect(b('Order', 'ItemFees', 'FBAPerUnitFulfillmentFee')).toBe('fulfilment');
    expect(b('Fulfillment Fee Refund', 'Item Fee Adjustment', 'FBA Pick & Pack Fee')).toBe('fulfilment');
    expect(b('Order', 'ItemFees', 'Shipping Chargeback CGST')).toBe('delivery');
    expect(b('other-transaction', 'other-transaction', 'Amazon Easy Ship Charges')).toBe('delivery');
    expect(b('other-transaction', 'other-transaction', 'MFNPostagePurchaseCompleteIGST')).toBe('delivery');
    expect(b('AmazonFees', 'Amazon Easy Ship Charges', 'Tax on fee - IGST')).toBe('delivery');
    expect(b('ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount')).toBe('ads');
    expect(b('FBAFees', 'FBA Inventory Storage Fee', 'Base fee')).toBe('storage');
    expect(b('FBAFees', 'FBA Removal Order: Return Fee', 'Tax on fee - CGST')).toBe('storage');
    expect(b('FBAFees', 'AWD Processing Fee', 'Base fee')).toBe('storage');
    expect(b('other-transaction', 'FBA Inventory Reimbursement', 'REVERSAL_REIMBURSEMENT')).toBe('reimbursements');
    expect(b('other-transaction', 'FBA Inventory Reimbursement', 'COMPENSATED_CLAWBACK')).toBe('reimbursements');
    expect(b('Other', 'Other Transactions', 'Reimbursement for Lost packages')).toBe('reimbursements');
    expect(b('TDS Reimbursement', 'Others', 'TDS Reimbursement')).toBe('tax');
    expect(b('Order', 'ItemWithheldTax', 'MarketplaceFacilitatorVAT-Principal')).toBe('tax');
    expect(b('other-transaction', 'other-transaction', 'Payable to Amazon')).toBe('balance');
    expect(b('Debt Adjustment', 'Debt Adjustment', 'Debt adjustment against COD Transactions')).toBe('balance');
    expect(b('Cancellation', 'Amazon Fees', 'OrderCancellationChargeIGST')).toBe('selling');
    expect(b('other-transaction', 'other-transaction', 'Subscription Fee')).toBe('selling');
    expect(b('Promotion Deduction', 'Promo Rebates', 'Principal')).toBe('promotions');
    expect(b('AmazonFees', 'Coupon Participation Fee', 'Base fee')).toBe('promotions');
    expect(b('other-transaction', 'other-transaction', 'AGSGlobalInboundTransportation')).toBe('storage');
    expect(b('FBAFees', 'FBA Customer Returns Fee (Non-Apparel and Non-Shoes) for ASIN: B0CG91H9MF', 'Base fee')).toBe('fulfilment');
    expect(b('other-transaction', 'other-transaction', 'Fee Adjustment')).toBe('other');
    expect(b('Something', 'New', 'Unheard of')).toBe('other');
  });

  const lines = [
    L('Order', 'ItemPrice', 'Principal', 1000, 'S1', 4), L('Order', 'ItemPrice', 'Product Tax', 180), L('Order', 'ItemFees', 'Commission', -100), L('Order', 'ItemFees', 'Commission IGST', -18),
    L('Order', 'ItemFees', 'FBA Weight Handling Fee', -50), L('Order', 'ItemTCS', 'TCS-IGST', -5), L('Refund', 'ItemPrice', 'Principal', -250), L('Refund', 'ItemFees', 'Commission', 25),
    L('Order', 'ItemPrice', 'Principal', 600, 'S2', 2), L('Order', 'ItemFees', 'Commission', -60, 'S2'),
    L('ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount', -120, null), L('other-transaction', 'other-transaction', 'Payable to Amazon', -40, null), L('FBAFees', 'FBA Inventory Storage Fee', 'Base fee', -30, null),
  ];

  it('adds back to exactly what Amazon paid, with tax set apart', () => {
    const p = profitOf(lines, new Map());
    expect(p.buckets).toMatchObject({ sales: 1600, refunds: -250, selling: -153, fulfilment: -50, ads: -120, storage: -30, tax: 175, balance: -40 });
    expect(p.income).toBe(1350); expect(p.charges).toBe(-353); expect(p.net).toBe(997);
    expect(p.paidOut).toBe(Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100);
    expect(p.shared).toBe(-150); expect(p.gstOnFees).toBe(-18);
    expect(p.profit).toBeNull(); // no costs yet: no invented profit
  });

  it('gives a profit only once every unit sold has a cost', () => {
    const some = profitOf(lines, new Map([['S1', 100]]));
    expect(some.unitsSold).toBe(6); expect(some.unitsWithCost).toBe(4); expect(some.profit).toBeNull();
    expect(some.products[0]).toMatchObject({ sku: 'S1', units: 4, sales: 1000, refunds: -250, charges: -143, net: 607, cost: 100, costOfGoods: 400, profit: 207, margin: 20.7 });
    expect(some.products[1]).toMatchObject({ sku: 'S2', profit: null, cost: null });
    const all = profitOf(lines, new Map([['S1', 100], ['S2', 150]]));
    expect(all.costOfGoods).toBe(700); expect(all.profit).toBe(297); expect(all.margin).toBe(18.56);
    // the product rows and the shared charges add back to the whole
    expect(Math.round((all.products.reduce((s, r) => s + r.net, 0) + all.shared) * 100) / 100).toBe(all.net);
  });

  it('reads a cost a person typed and refuses nonsense', () => {
    expect(readCost('1,250.50')).toEqual({ ok: true, value: 1250.5 });
    expect(readCost('₹ 99')).toEqual({ ok: true, value: 99 });
    expect(readCost('')).toEqual({ ok: true, value: null });
    expect(readCost(null)).toEqual({ ok: true, value: null });
    expect(readCost('-5')).toEqual({ ok: false });
    expect(readCost('abc')).toEqual({ ok: false });
    expect(readCost(0)).toEqual({ ok: true, value: 0 });
  });
});
