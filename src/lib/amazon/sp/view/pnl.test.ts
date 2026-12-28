import { describe, expect, it } from 'vitest';
import { lastDayOf, monthsBack, pnlOf, sheetOf } from './pnl';
import type { PayLine } from './profit';

const line = (sku: string | null, txType: string, amountType: string, description: string, amount: number, qty = 0): PayLine => ({ sku, txType, amountType, description, amount, qty });
const sale = (sku: string, amount: number, qty: number) => [line(sku, 'Order', 'ItemPrice', 'Principal', amount, qty), line(sku, 'Order', 'ItemFees', 'Commission', -amount * 0.1)];

describe('months', () => {
  it('counts back across a year end, oldest first', () => expect(monthsBack('2027-02-03', 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']));
  it('knows the last day of a month', () => { expect(lastDayOf('2026-02')).toBe('2026-02-28'); expect(lastDayOf('2026-12')).toBe('2026-12-31'); });
});

describe('the monthly P&L', () => {
  const months = ['2026-11', '2026-12'];
  const lines = new Map([
    ['2026-11', [...sale('A', 1000, 2), line(null, 'ServiceFee', 'Cost of Advertising', 'TransactionTotalAmount', -100)]],
    ['2026-12', [...sale('A', 2000, 4), line('A', 'Refund', 'ItemPrice', 'Principal', -500)]],
  ]);
  const costs = new Map([['A', 200]]);

  it('works each month from the payout, then ads billed outside it, then the cost of goods', () => {
    const p = pnlOf(months, lines, costs, new Map([['2026-11', 250], ['2026-12', 300]]), new Map());
    const [nov, dec] = p.months;
    expect(nov.pay.net).toBe(800);          // 1000 - 100 commission - 100 ads in the payout
    expect(nov.adsOutside).toBe(-150);      // 250 spent, 100 of it already in the payout
    expect(nov.afterAds).toBe(650);
    expect(nov.profit).toBe(250);           // less 2 units × 200
    expect(dec.pay.net).toBe(1300);
    expect(dec.adsOutside).toBe(-300);
    expect(dec.profit).toBe(200);           // 1300 - 300 - 4 × 200
  });

  it('the total is the sum of the months', () => {
    const p = pnlOf(months, lines, costs, new Map([['2026-11', 250], ['2026-12', 300]]), new Map());
    expect(p.total.pay.net).toBe(2100);
    expect(p.total.adsOutside).toBe(-450);
    expect(p.total.profit).toBe(p.months[0].profit! + p.months[1].profit!);
    expect(p.total.margin).toBe(15);        // 450 of 3000
  });

  it('with no ads account linked nothing is added and the sheet has no ads rows of its own', () => {
    const p = pnlOf(months, lines, costs, null, new Map());
    expect(p.months[0].adsOutside).toBe(0);
    expect(p.months[0].adSpend).toBeNull();
    expect(sheetOf(p).map((r) => r.label)).not.toContain('Advertising billed outside the payout');
    expect(sheetOf(p).map((r) => r.label)).toContain('Advertising');   // the ads Amazon took from the payout still show
  });

  it('takes the other expenses of a month off its profit and off the total', () => {
    const p = pnlOf(months, lines, costs, null, new Map(), new Map([['2026-12', 150]]));
    expect(p.months[0].expenses).toBe(0);
    expect(p.months[1].expenses).toBe(-150);
    expect(p.months[1].profit).toBe(350);    // 1300 - 800 cost - 150
    expect(p.total.profit).toBe(p.months[0].profit! + p.months[1].profit!);
    expect(sheetOf(p).find((r) => r.label === 'Other expenses')!.values).toEqual([0, -150]);
    expect(sheetOf(pnlOf(months, lines, costs, null, new Map())).map((r) => r.label)).not.toContain('Other expenses');
  });

  it('gives no profit for a month where a unit has no cost', () => {
    const p = pnlOf(months, new Map([['2026-11', sale('B', 500, 1)]]), costs, null, new Map());
    expect(p.months[0].profit).toBeNull();
    expect(p.months[1].pay.net).toBe(0);
    expect(p.hasPayouts).toBe(true);
  });

  it('the sheet has one value a month and a total on every figure row, and shows sales by order date when held', () => {
    const p = pnlOf(months, lines, costs, null, new Map([['2026-12', { sales: 2600, units: 5, days: 27 }]]));
    const rows = sheetOf(p);
    for (const r of rows.filter((x) => x.kind !== 'head')) expect(r.values).toHaveLength(2);
    const ordered = rows.find((r) => r.label === 'Sales by order date')!;
    expect(ordered.values).toEqual([null, 2600]);
    expect(ordered.total).toBe(2600);
    expect(rows.find((r) => r.label === 'Profit')!.total).toBe(900);
  });
});
