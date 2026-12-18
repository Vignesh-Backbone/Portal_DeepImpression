import { describe, expect, it } from 'vitest';
import { dealValue, latestDeck, readCommercials, finalDeal, guessFinalFees } from './proposalDeck';

const files = [
  { id: 'a', name: 'DRAFT – Sennheiser India x Backbone – Marketplace Proposal (Dec 2026)', modifiedTime: '2026-12-17T04:57:13Z', url: 'https://docs.google.com/a' },
  { id: 'b', name: 'Sennheiser Proposal.pdf', modifiedTime: '2026-07-21T09:34:00Z', url: null },
  { id: 'c', name: 'DRAFT – Backbone x KDM Commercial Proposal – 15 Dec 2026', modifiedTime: '2026-12-15T04:51:37Z', url: null },
];

// The quote slide of the real Sennheiser draft, as Drive gives it
const SENNHEISER = `QUOTE  \nCommercials  \nService  \nBasis  \nFee  \nOperations, catalog management and CAM  \nMonthly retainer  \n₹\\_\\_\\_\\_ /month  \nAdvertising management (Amazon, then Flipkart)  \n% of monthly ad spend  \n3% of ad spend \\[confirm\\]  \nContent creation – phase one  \nPer SKU, priced separately  \n₹\\_\\_\\_\\_ /SKU  x  \\_\\_\\_ SKUs  \nFlipkart account set-up and launch  \nOne-time  \n₹\\_\\_\\_\\_ one-time  \n`;

describe('proposal decks', () => {
  it('finds the latest deck for a brand and the older ones close to it', () => {
    expect(latestDeck(files, 'Sennheiser')).toMatchObject({ deck: { id: 'a' }, others: [] });
    expect(latestDeck(files, 'KDM')?.deck.id).toBe('c');
    expect(latestDeck(files, 'Krispino')).toBeNull();
  });
  it('takes no value from a draft with blanks, and says why', () => {
    const v = dealValue(readCommercials(SENNHEISER), 0);
    expect(v.value).toBeNull();
    expect(v.why).toMatch(/blanks/);
  });
  it('takes the first-year value when the fees are stated plainly', () => {
    const c = readCommercials('Commercials\nOperations and CAM\nMonthly retainer\n₹75,000 /month\nFlipkart set-up\nOne-time\n₹1.5 lakh one-time\nAds\n3% of ad spend\n');
    expect(c).toMatchObject({ monthly: [75000], oneTime: [150000], percents: ['3% of ad spend'] });
    expect(dealValue(c, 0)).toEqual({ value: 1_050_000, terms: '₹75,000/month · ₹1,50,000 one-time · 3% of ad spend', why: null });
  });
  it('asks when there are two monthly fees or two recent versions', () => {
    const two = readCommercials('Pricing\nPlan A retainer ₹50,000 per month\nPlan B retainer ₹80,000 per month\n');
    expect(dealValue(two, 0).value).toBeNull();
    expect(dealValue(readCommercials('Fees\nMonthly retainer ₹60,000/month\n'), 1).why).toMatch(/2 versions/);
  });
});

describe('the final proposal, as sent', () => {
  it('values the first year of fixed fees and keeps the rest as terms', () => {
    expect(finalDeal({ monthlyInr: 100000, variable: '3% of total net sales', extra: 'Content ₹1,50,000/month, optional' }))
      .toEqual({ value: 1200000, terms: '₹1,00,000/month · + 3% of total net sales · (Content ₹1,50,000/month, optional)' });
    expect(finalDeal({ monthlyInr: 0, oneTimeInr: 50000 }).value).toBe(50000);
  });

  it('reads the fees of the Precot quick commerce deck (full scope = all three platforms)', () => {
    const slide = [
      'Commercials: a fixed retainer per platform plus a 3% variable fee', 'MONTHLY RETAINER', '₹35,000', 'per platform, per month',
      'VARIABLE FEE', '3%', 'of net sales on the managed platforms', 'Platforms managed', 'Monthly retainer', 'Variable',
      'Any one platform', '₹35,000', '3% of net sales', 'Any two platforms', '₹70,000', '3% of net sales',
      'Blinkit + Zepto + Instamart', '₹1,05,000', '3% of net sales',
    ].join('\n');
    const g = guessFinalFees(slide);
    expect(g.monthlyInr).toBe(105000);
    expect(g.variable).toBe('3% of net sales');
    expect(g.others).toContain('₹35,000/month');
  });
});
