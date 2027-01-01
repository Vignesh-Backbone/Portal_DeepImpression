import { describe, expect, it } from 'vitest';
import { ALL, applyInputs, monthsOf, pnlOf, readInputs, skuLine, soldOf, type PnlInputs } from './brandPnl';
import type { PriceRow } from './brandPriceRules';
import { pnlPage } from './brandPagesHtml';

const row = (o: Partial<PriceRow>): PriceRow => ({ platform: 'Zepto', sku: '1', code: '', product: 'Cable', category: '', mrp: 999, units: 0, filePrice: 118, enteredPrice: null, cogs: 40, chargePct: null, by: null, at: null, ...o });
const lines = [
  ['2026-12-01', 'Zepto', '1', 'Cable', 10, 1180, 0, 0, 0, null],
  ['2026-12-02', 'Zepto', '1', 'Cable', 5, 590, 0, 0, 0, null],
  ['2026-12-02', 'Zepto', 'Ads · All campaigns', 'Zepto ads', 0, 0, 0, 300, 0, null],
  ['2026-12-02', 'Zepto', '2', 'Earbuds', 3, 0, 0, 0, 0, null],
  ['2026-12-03', 'Blinkit', '9', 'Speaker', 4, 2000, 0, 50, 0, null],
  ['2026-11-30', 'Zepto', '1', 'Cable', 2, 236, 0, 0, 0, null],
  ['bad', 'Zepto', '1', 'Cable', 2, 236, 0, 0, 0, null],
];
const prices = [row({}), row({ sku: '2', product: 'Earbuds', filePrice: null, cogs: null }), row({ platform: 'Blinkit', sku: '9', product: 'Speaker', filePrice: null, enteredPrice: 236, cogs: 100, chargePct: 10, mrp: 1180 })];
const inputs: PnlInputs = { platforms: { zepto: { chargePct: 5, gstPct: 18 } }, expenses: [
  { id: 'a', platform: 'Zepto', month: '2026-12', label: 'Salaries', amount: 100, by: 'A', at: '' },
  { id: 'b', platform: ALL, month: '2026-12', label: 'Rent', amount: 230, by: 'A', at: '' },
  { id: 'c', platform: 'Zepto', month: '2026-11', label: 'Salaries', amount: 999, by: 'A', at: '' }] };

describe('one product', () => {
  it('earns the invoice price without GST, less charges and COGS', () => {
    const l = skuLine('Zepto', '1', 'Cable', 15, row({}), { chargePct: 5, gstPct: 18 });
    expect(l).toMatchObject({ price: 100, charges: 5, profitUnit: 55, sales: 1500, cogsTotal: 600, chargesTotal: 75, profit: 825, missing: null });
    expect(l.breakEven).toBeCloseTo(0.55);                        // 55 of every 100 of sales can go to ads
    expect(l.breakEvenMrp).toBeCloseTo(55 / (999 / 1.18));        // against the shelf price without GST
  });
  it('uses its own charges rate, and says what is missing', () => {
    expect(skuLine('Zepto', '1', 'Cable', 1, row({ chargePct: 0 }), { chargePct: 5, gstPct: 18 })).toMatchObject({ chargePct: 0, charges: 0, profitUnit: 60 });
    expect(skuLine('Zepto', '2', 'Earbuds', 3, row({ filePrice: null, cogs: null }), { chargePct: 5, gstPct: 18 })).toMatchObject({ price: null, profit: null, breakEven: null, missing: 'price' });
    expect(skuLine('Zepto', '1', 'Cable', 3, row({ cogs: null }), { chargePct: 5, gstPct: 18 })).toMatchObject({ sales: 300, profit: null, missing: 'cogs' });
    expect(skuLine('Zepto', 'x', 'Unknown', 3, null, { chargePct: 5, gstPct: 18 })).toMatchObject({ product: 'Unknown', missing: 'price' });
  });
});

describe('a month by platform', () => {
  const sold = soldOf(lines);
  it('adds the page lines per month, platform and product', () => {
    expect(monthsOf(sold)).toEqual(['2026-12', '2026-11']);
    expect(sold.find((s) => s.month === '2026-12' && s.sku === '1')).toMatchObject({ units: 15, adSpend: 0 });
  });
  it('takes ads and fixed expenses off, sharing a common expense by sales', () => {
    const v = pnlOf(sold, prices, inputs, '2026-12'), z = v.platforms.find((p) => p.platform === 'Zepto')!, b = v.platforms.find((p) => p.platform === 'Blinkit')!;
    // Zepto: 15 cables at 100 = 1500; the earbuds have no price, so they are left out and counted as open
    expect(z).toMatchObject({ units: 18, sales: 1500, cogs: 600, charges: 75, contribution: 825, adSpend: 300, openUnits: 3, openSkus: 1 });
    // Blinkit: 4 at 236/1.18 = 200 -> 800, its own 10% charges, 100 COGS
    expect(b).toMatchObject({ sales: 800, cogs: 400, charges: 80, contribution: 320, adSpend: 50 });
    // rent 230 by sales 1500 : 800 -> 150 and 80
    expect(z.fixed).toBe(250); expect(b.fixed).toBe(80);
    expect(z.profit).toBe(275); expect(b.profit).toBe(190);
    expect(v.total).toMatchObject({ sales: 2300, adSpend: 350, fixed: 330, profit: 465, openSkus: 1 });
    expect(v.expenses.map((e) => e.id)).toEqual(['a', 'b']);
  });
  it('adds every month together', () => {
    const v = pnlOf(sold, prices, inputs, '');
    expect(v.platforms.find((p) => p.platform === 'Zepto')).toMatchObject({ units: 20, sales: 1700, fixed: 1249 });
  });
});

describe('what the team fills', () => {
  const id = () => 'new';
  it('reads nothing as nothing', () => {
    expect(readInputs(null)).toEqual({ platforms: {}, expenses: [] });
    expect(readInputs({ platforms: { Zepto: { chargePct: 'x' } }, expenses: [{ month: 'bad', label: 'a', amount: 1 }, { id: 'k', month: '2026-12', label: 'Rent', amount: '5' }] }))
      .toEqual({ platforms: { Zepto: { chargePct: 0, gstPct: 18 } }, expenses: [{ id: 'k', platform: ALL, month: '2026-12', label: 'Rent', amount: 5, by: '', at: '' }] });
  });
  it('saves rates for the brand\u2019s own platforms only', () => {
    expect(applyInputs({ platforms: { zepto: { chargePct: '2.5', gstPct: '' } } }, inputs, ['Blinkit', 'Zepto'], 'B', 'now', id).ok?.platforms.Zepto).toEqual({ chargePct: 2.5, gstPct: 18 });
    expect(applyInputs({ platforms: { Amazon: { chargePct: 2 } } }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/not on this page/);
    expect(applyInputs({ platforms: { Zepto: { chargePct: 120 } } }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/between 0 and 100/);
    expect(applyInputs({}, inputs, ['Zepto'], 'B', 'now', id).error).toBe('Nothing to save.');
  });
  it('replaces one month\u2019s expenses and leaves the other months alone', () => {
    const r = applyInputs({ month: '2026-12', expenses: [{ id: 'a', platform: 'Zepto', label: 'Salaries', amount: '100' }, { platform: 'all platforms', label: 'Software', amount: '1,500' }, { label: '', amount: '' }] }, inputs, ['Blinkit', 'Zepto'], 'B', 'now', id).ok!;
    expect(r.expenses).toEqual([inputs.expenses[2], inputs.expenses[0], { id: 'new', platform: ALL, month: '2026-12', label: 'Software', amount: 1500, by: 'B', at: 'now' }]);
    expect(applyInputs({ month: '2026-12', expenses: [{ platform: 'Amazon', label: 'x', amount: 5 }] }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/Choose a platform/);
    expect(applyInputs({ month: '2026-12', expenses: [{ platform: 'Zepto', label: 'x', amount: -5 }] }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/above 0/);
    expect(applyInputs({ month: '2026-12', expenses: [{ platform: 'Zepto', label: '', amount: 5 }] }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/Name each expense/);
    expect(applyInputs({ month: 'Dec', expenses: [] }, inputs, ['Zepto'], 'B', 'now', id).error).toMatch(/Choose a month/);
  });
});

describe('the profit and loss page', () => {
  it('holds its data without letting it break out', () => {
    const evil = '</script><img src=x onerror=alert(1)>', sold = soldOf([['2026-12-01', 'Zepto', '1', evil, 1, 0, 0, 0, 0, null]]);
    const html = pnlPage({ label: 'HAMMER', logo: null, views: { '': pnlOf(sold, [], { platforms: {}, expenses: [] }, '') }, months: ['2026-12'], month: '2026-12', platforms: ['Zepto'], rates: { Zepto: { chargePct: 0, gstPct: 18 } }, api: '/d/pnl', back: '/d', prices: '/d/prices', reco: '/d/reco' });
    expect(html).not.toContain(evil);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(scripts).toHaveLength(2);
    for (const s of scripts) expect(() => new Function(s)).not.toThrow();
  });
});
