import { describe, expect, it } from 'vitest';
import { ctcRows, splitCtc } from '@/lib/ctc';
// figures checked against the "EPF revision to Salary structure" sheet
describe('salary structure from CTC', () => {
  it('matches the sheet for a round CTC, PF at the ceiling', () => {
    const s = splitCtc(600000);
    expect(s).toMatchObject({ basic: 300000, hra: 150000, special: 97170, grossA: 547170, epf: 36000, gratuity: 14430, grossC: 50430, professionalTax: 2400, takeHome: 511170, ok: true });
    expect(s.grossA + s.grossB + s.grossC + s.professionalTax).toBe(600000);
  });
  it('matches the sheet below the PF ceiling', () => {
    expect(splitCtc(330000)).toMatchObject({ basic: 165000, hra: 82500, special: 52364, epf: 19800, gratuity: 7936, takeHome: 280064 });   // sheet: 52,363.5 and 7,936.5 before rounding to the rupee
    expect(splitCtc(550000)).toMatchObject({ epf: 33000 });
    expect(Math.abs(splitCtc(550000).special - 88872.5)).toBeLessThanOrEqual(0.5);
  });
  it('takes variable pay out of the fixed part', () => {
    const s = splitCtc(1480000, 74000);
    expect(s).toMatchObject({ fixed: 1406000, basic: 703000, hra: 351500, grossB: 74000, epf: 36000, gratuity: 33814, special: 279286 });
    expect(s.grossA + s.grossB + s.grossC + s.professionalTax).toBe(1480000);
  });
  it('always adds back to the CTC and flags a CTC too small to split', () => {
    for (const c of [180000, 418500, 792000, 3000000, 1234567]) { const s = splitCtc(c, c > 500000 ? 12345 : 0); expect(s.grossA + s.grossB + s.grossC + s.professionalTax).toBe(c); }
    expect(splitCtc(0).ok).toBe(false); expect(splitCtc(Number.NaN).ctc).toBe(0);
    expect(ctcRows(splitCtc(600000)).find((r) => r.key === 'basic')!.monthly).toBe(25000);
  });
});
