import { describe, expect, it } from 'vitest';
import { buildLetter, dotDate, letterFileName, letterPlainText, monthDate, ordinalDate, rupeeWords, slashDate } from './text';
import { letterDataSchema, type LetterData } from './types';
import { letterDocx } from './docx';
import { letterPdf } from './pdf';

const base = { name: 'Asha Rao', date: '2026-12-07', email: 'asha@example.com', address: '12 Lake Road\nBengaluru 560001', designation: 'Graphic Designer', department: 'Creative', reportingTo: 'Mr. Test Lead', joiningDate: '2027-01-04', ctc: 330000, gender: 'Female' };
const make = (kind: LetterData['kind'], extra: Record<string, unknown> = {}) => letterDataSchema.parse({ kind, ...base, ...extra });

describe('HR letters', () => {
  it('writes dates the way each format does', () => {
    expect(dotDate('2026-12-07')).toBe('07.12.2026');
    expect(slashDate('2026-11-07')).toBe('07/11/2026');
    expect(monthDate('2025-11-01')).toBe('November 01, 2025');
    expect(ordinalDate('2025-11-01')).toBe('November 1st, 2025');
    expect(ordinalDate('2025-11-22')).toBe('November 22nd, 2025');
  });

  it('writes rupees in words, Indian counting', () => {
    expect(rupeeWords(330000, true)).toBe('Three Lakhs Thirty Thousand');
    expect(rupeeWords(2400000)).toBe('Twenty Four Lakh');
    expect(rupeeWords(100000, true)).toBe('One Lakh');
    expect(rupeeWords(12345678)).toBe('One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight');
    expect(rupeeWords(815)).toBe('Eight Hundred Fifteen');
  });

  it('offer letter carries the details and the calculator split', () => {
    const t = letterPlainText(buildLetter(make('OFFER', { contractTakeHome: 23000 })));
    expect(t).toContain('Dear Asha Rao 07.12.2026');
    expect(t).toContain('INR 3,30,000/- (Three Lakhs Thirty Thousand Rupees Only),');
    expect(t).toContain('Employment Start Date: 04.01.2027');
    expect(t).toContain('Basic Salary | 165000 | 13750');
    expect(t).toContain('House Rent Allowance | 82500 | 6875');
    expect(t).toContain('Final Cost to Company | 330000 | 27500');
    expect(t).toContain('take-home salary will be ₹23,000.');
    expect(t).toContain('The first two (2) months of your employment will be on contract basis.');
    expect(t).not.toMatch(/undefined|NaN|\[object/);
  });

  it('offer letter without the contract months leaves those lines out', () => {
    const t = letterPlainText(buildLetter(make('OFFER', { contract: false })));
    expect(t).not.toContain('contract basis');
    expect(t).not.toContain('initial two (2) months');
    expect(t).toContain('probationary period of six (6) months');
  });

  it('letter of appointment numbers its 25 clauses and adds up to the CTC', () => {
    const blocks = buildLetter(make('LOA', { ctc: 2400000, designation: 'Chief Operating Officer', joiningDate: '2025-11-01', date: '2025-11-01' }));
    const heads = blocks.filter((b) => b.t === 'h').map((b) => (b as { text: string }).text);
    expect(heads).toHaveLength(25);
    expect(heads[0]).toBe('1. Designation and Employment');
    expect(heads[24]).toBe('25. Statutory Compliance & Jurisdiction');
    const t = letterPlainText(blocks);
    expect(t).toContain('INR 2400000 (Rupees Twenty Four Lakh Only)');
    expect(t).toContain('effective from the date of joining November 01, 2025.');
    expect(t).toContain('Final Cost to Company | 2400000 | 200000');
    expect(t).not.toContain('Employee ID');
  });

  it('NDA names the employee and address on one line', () => {
    const t = letterPlainText(buildLetter(make('NDA')));
    expect(t).toContain('made on December 7th, 2026 (“Effective Date”)');
    expect(t).toContain('Employee: Asha Rao, residing at 12 Lake Road, Bengaluru 560001 (“Employee”)');
    expect(t).toContain('11) Notices');
  });

  it('relieving letter', () => {
    const d = make('RELIEVING', { joiningDate: '2026-03-01', lastWorkingDate: '2026-10-31', date: '2026-11-07', signatoryName: 'Test Signer', signatoryTitle: 'COO' });
    const t = letterPlainText(buildLetter(d));
    expect(t).toContain('You are hereby relieved from your duties as on 31/10/2026.');
    expect(t).toContain('as Graphic Designer from 01/03/2026 to 31/10/2026.');
    expect(letterFileName(d)).toBe('Relieving letter - Asha Rao - 07 Nov 2026');
  });

  it('refuses a letter with missing details', () => {
    expect(letterDataSchema.safeParse({ kind: 'OFFER', name: 'A', date: '2026-12-07' }).success).toBe(false);
    expect(letterDataSchema.safeParse({ kind: 'RELIEVING', ...base, lastWorkingDate: '2026-01-01', signatoryName: 'x', signatoryTitle: 'y' }).success).toBe(false); // before joining
    expect(letterDataSchema.safeParse({ kind: 'LOA', ...base, variable: 400000 }).success).toBe(false);
  });

  it('typed details cannot add bold marks', () => {
    const t = buildLetter(make('RELIEVING', { name: 'A <b>B', lastWorkingDate: '2027-02-01', signatoryName: 's', signatoryTitle: 't' }));
    expect(JSON.stringify(t)).toContain('Dear A bB,');
  });

  it('draws every kind as Word and PDF', async () => {
    for (const d of [make('OFFER', { contractTakeHome: 23000 }), make('LOA'), make('NDA'), make('RELIEVING', { lastWorkingDate: '2027-06-30', signatoryName: 'Test Signer', signatoryTitle: 'COO' })]) {
      const blocks = buildLetter(d);
      const docx = await letterDocx(blocks, d.kind, 'x');
      const pdf = await letterPdf(blocks, d.kind, 'x');
      expect(docx.subarray(0, 2).toString()).toBe('PK');
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
      if (process.env.HR_OUT) { const fs = await import('node:fs'); fs.writeFileSync(`${process.env.HR_OUT}/${d.kind}.docx`, docx); fs.writeFileSync(`${process.env.HR_OUT}/${d.kind}.pdf`, pdf); }
    }
  }, 60000);
});
