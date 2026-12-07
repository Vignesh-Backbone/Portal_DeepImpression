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
