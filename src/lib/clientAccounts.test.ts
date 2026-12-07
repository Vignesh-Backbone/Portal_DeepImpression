import { describe, expect, it } from 'vitest';
import { dataSourceOf, modelLabel, readAccounts } from './clientAccounts';

describe('client accounts', () => {
  it('names the data source per platform', () => {
    expect(dataSourceOf('Amazon')).toBe('Kwick Metrics');
    expect(dataSourceOf('Flipkart')).toBe('Grok automation');
  });
  it('spells out account models', () => {
    expect(modelLabel('SC')).toBe('Seller Central');
    expect(modelLabel('sc/vc')).toBe('Seller + Vendor Central');
    expect(modelLabel('Yes')).toBeNull();
    expect(modelLabel(null)).toBeNull();
  });
  it('ignores malformed entries', () => {
    expect(readAccounts([{ market: 'UAE', legalName: 'X', platforms: [{ name: 'Noon', model: 'SC' }, null] }, { foo: 1 }, null])).toEqual([
      { market: 'UAE', legalName: 'X', platforms: [{ name: 'Noon', model: 'SC' }] },
    ]);
    expect(readAccounts('nope')).toEqual([]);
  });
});

import { asinClash, marketsOf, parseAsins, readBrands } from './clientAccounts';

describe('client brands', () => {
  it('reads ASINs from pasted text and links', () => {
    expect(parseAsins('B0ABC12345, b0abc12345\nhttps://www.amazon.ae/dp/B0XYZ98765?th=1  nope')).toEqual({ asins: ['B0ABC12345', 'B0XYZ98765'], bad: ['nope'] });
  });
  it('splits account markets', () => {
    expect(marketsOf([{ legalName: null, market: 'India, USA & UK', platforms: [] }, { legalName: null, market: 'UAE', platforms: [] }])).toEqual(['India', 'USA', 'UK', 'UAE']);
  });
  it('finds an ASIN given to two brands in one market', () => {
    const b = [{ name: 'BSY', asins: [{ asin: 'B0ABC12345', market: 'India' }] }, { name: 'Malono', asins: [{ asin: 'B0ABC12345', market: 'India' }] }];
    expect(asinClash(b)).toEqual({ asin: 'B0ABC12345', market: 'India', brands: ['BSY', 'Malono'] });
    expect(asinClash([b[0], { name: 'Malono', asins: [{ asin: 'B0ABC12345', market: 'UK' }] }])).toBeNull();
  });
  it('ignores malformed brands', () => {
    expect(readBrands([{ name: 'Exint', asins: [{ asin: 'B0ABC12345', market: 'UAE' }, 3] }, { x: 1 }])).toEqual([{ name: 'Exint', driveFolderId: null, asins: [{ asin: 'B0ABC12345', market: 'UAE' }] }]);
  });
});

import { platformLogo } from './clientAccounts';

describe('platform logos', () => {
  it('finds the logo by platform name', () => {
    expect(platformLogo('Amazon')).toBe('/platform-logos/amazon.webp');
    expect(platformLogo('Swiggy Instamart')).toBe('/platform-logos/instamart.webp');
    expect(platformLogo('Blink it')).toBe('/platform-logos/blinkit.webp');
    expect(platformLogo('JioMart')).toBeNull();
  });
});
