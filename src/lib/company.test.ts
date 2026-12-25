import { describe, expect, it } from 'vitest';
import { COMPANY_DEFAULTS, withCompanyDefaults } from './company';

describe('company details', () => {
  it('fills every blank detail with the official company details', () => {
    const c = withCompanyDefaults({ name: 'Backbone', address: null, gstin: '  ' });
    expect(c.legalName).toBe('BBONE Global Marketing Solutions Pvt Ltd');
    expect(c.gstin).toBe('29AANCB9862B1ZA');
    expect(c.address).toContain('Bengaluru');
    expect(c.address).toContain('560094');
    expect(c.officeAddress).toContain('Coimbatore');
    expect(c.officeAddress).toContain('641014');
  });
  it('never overrides what an admin typed', () => {
    const c = withCompanyDefaults({ name: 'Custom', address: '1 Main Road, Salem', phone: '+91 90000 00000' });
    expect(c.name).toBe('Custom');
    expect(c.address).toBe('1 Main Road, Salem');
    expect(c.phone).toBe('+91 90000 00000');
    expect(c.gstin).toBe(COMPANY_DEFAULTS.gstin);
  });
  it('keeps the GSTIN in a valid format', () => {
    expect(COMPANY_DEFAULTS.gstin).toMatch(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
    expect(COMPANY_DEFAULTS.gstin.startsWith('29')).toBe(true); // 29 = Karnataka
  });
});
