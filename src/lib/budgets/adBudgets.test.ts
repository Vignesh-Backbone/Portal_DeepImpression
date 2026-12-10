import { describe, expect, it } from 'vitest';
import { istMonth, parseAmount, parsePasted, currencyFor, monthLabel } from './adBudgets';

describe('ad budgets', () => {
  it('reads Vineeth\'s message for Double Horse December', () => {
    const { rows, skipped } = parsePasted('Swiggy- 3.5 Lakhs\nBlinkit- 7 lakhs\nZepto - 3 Lakhs\nAmazon - 1.5 Lakhs\nFlipkart - 1 Lakh\nBig basket - 1 Lakh');
    expect(skipped).toEqual([]);
    expect(rows.map((r) => [r.platform, r.amount])).toEqual([['Swiggy Instamart', 350000], ['Blinkit', 700000], ['Zepto', 300000], ['Amazon India', 150000], ['Flipkart', 100000], ['BigBasket', 100000]]);
  });
  it('reads Excel and other amount styles', () => {
    expect(parsePasted('Noon UAE\t25000').rows).toEqual([{ platform: 'Noon UAE', amount: 25000, currency: 'AED' }]);
    expect(parseAmount('₹2,50,000')).toBe(250000);
    expect(parseAmount('1.2 Cr')).toBe(12000000);
    expect(parseAmount('75k')).toBe(75000);
    expect(parseAmount('soon')).toBeNull();
    expect(parsePasted('hello there').skipped).toEqual(['hello there']);
  });
  it('months in India time', () => {
    expect(istMonth(new Date('2026-11-30T19:00:00Z'))).toBe('2026-12');
    expect(istMonth(new Date('2026-12-10T05:00:00Z'), -1)).toBe('2026-11');
    expect(istMonth(new Date('2027-01-15T05:00:00Z'), -1)).toBe('2026-12');
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(currencyFor('Noon KSA')).toBe('SAR');
  });
});
