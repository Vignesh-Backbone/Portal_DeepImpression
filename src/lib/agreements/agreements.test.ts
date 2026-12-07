import { describe, expect, it } from 'vitest';
import { agreementDataSchema, type IndiaData, type UaeData } from './types';
import { buildAgreement, agreementFileName, leftovers, type Block } from './text';
import { inr, longDate, pctWords } from './format';
import { agreementDocx } from './docx';
import { agreementPdf } from './pdf';

const client = {
  legalName: 'Sample Foods Pvt Ltd', address: '12 MG Road, Bengaluru 560001', registration: 'ABCDE1234F',
  signatoryName: 'Asha Rao', signatoryDesignation: 'Director', phone: '9800000000', email: 'asha@samplefoods.in',
  brand: 'Sample Foods', business: 'packaged food', invoiceEntity: 'Sample Foods Pvt Ltd',
};

export const india: IndiaData = {
  country: 'IN', agreementDate: '2026-08-22', commencementDate: '2026-08-20', paymentDays: 10, client,
  platforms: [
    { name: 'Amazon.in - Clicktech (Vendor / 1P)', level: 'full', vendor: true, basis: 'Net Invoice Value', floor: 4000000 },
    { name: 'Amazon.in - Cocoblu (Vendor / 1P)', level: 'full', vendor: true, basis: 'Net Invoice Value', floor: null },
    { name: 'Flipkart Marketplace', level: 'full', vendor: false, basis: 'Net Payment Receipts', floor: 1500000 },
    { name: 'Flipkart Minutes', level: 'ads', vendor: false, basis: 'Net Payment Receipts', floor: null },
    { name: 'Blinkit', level: 'ads', vendor: false, basis: 'Net Payment Receipts', floor: null },
  ],
  retainer: [{ period: 'From the commencement date up to and including November 2026', amount: 70000 }, { period: 'From December 2026 onwards', amount: 75000 }],
  variablePct: 2,
};

const uae: UaeData = {
  country: 'UAE', agreementDate: '2026-01-01', commencementDate: '2026-01-01', paymentDays: 30,
  client: { ...client, legalName: 'Gulf Trading FZE', registration: 'Dubai, UAE', invoiceEntity: 'Gulf Trading FZE', business: 'consumer electronics' },
  territory: 'the UAE', scope: ['New Listings, Listing Audit and Optimizations'], retainerInr: 100000, retainerUsd: 1100,
  retainerRemarks: 'Including AMS Management', variablePct: 2, variableNote: 'On incremental sales above INR 35 Lakhs',
};

const text = (bs: Block[]) => JSON.stringify(bs);

/** Every sub-clause like "A3.2" must be followed by "A3.3", never "A3.4". */
function gaps(bs: Block[]): string[] {
  const nums = bs.filter((b): b is Extract<Block, { t: 'p' }> => b.t === 'p').map((b) => /^([AB]\d+)\.(\d+) /.exec(b.text)).filter(Boolean) as RegExpExecArray[];
  const last: Record<string, number> = {};
  const bad: string[] = [];
  for (const m of nums) { const want = (last[m[1]] ?? 0) + 1; if (Number(m[2]) !== want) bad.push(m[0]); last[m[1]] = Number(m[2]); }
  return bad;
}

describe('format', () => {
  it('writes Indian rupees, dates and per cent', () => {
    expect(inr(4000000)).toBe('40,00,000');
    expect(inr(75000)).toBe('75,000');
    expect(longDate('2026-08-22')).toBe('22nd August 2026');
    expect(longDate('2026-01-11')).toBe('11th January 2026');
    expect(pctWords(2)).toBe('two per cent (2%)');
  });
});

describe('India agreement', () => {
  it('passes the schema', () => { expect(agreementDataSchema.safeParse(india).success).toBe(true); });
  it('has no master leftovers and no numbering gaps', () => {
    const b = buildAgreement(india);
    expect(leftovers(b)).toEqual([]);
    expect(gaps(b)).toEqual([]);
    const t = text(b);
    expect(t).toContain('Rs. 40,00,000');
    expect(t).toContain('two per cent (2%)');
    expect(t).toContain('Purchase order management with Clicktech and Cocoblu');
    expect(t).toContain('No variable fee shall be payable in respect of Flipkart Minutes and Blinkit');
    expect(t.match(/commence from 20th August 2026/g)?.length).toBe(2);
  });
  it('drops floors and PO duties for a simple seller client', () => {
    const b = buildAgreement({ ...india, platforms: [{ name: 'Amazon.in', level: 'full', vendor: false, basis: 'Net Sales', floor: null }], variablePct: 0 });
    const t = text(b);
    expect(leftovers(b)).toEqual([]);
    expect(gaps(b)).toEqual([]);
    expect(t).not.toContain('MONTHLY FLOOR'); expect(t).not.toContain('Locking of Floors');
    expect(t).not.toContain('Purchase order management');
    expect(t).toContain('No variable fee is payable');
  });
  it('names the file like the skill does', () => {
    expect(agreementFileName(india, 1)).toBe('Consultancy Agreement - BBONE x Sample Foods - 22 Aug 2026');
    expect(agreementFileName(india, 3)).toMatch(/ - v3$/);
  });
});

describe('UAE agreement', () => {
  it('builds cleanly', () => {
    const b = buildAgreement(uae);
    expect(leftovers(b)).toEqual([]);
    const t = text(b);
    expect(t).toContain('Export of Services without IGST');
    expect(t).toContain('INR 1,00,000 ($1,100)');
    expect(t).toContain('within 30 days');
  });
});

describe('files', () => {
  it('writes a Word file and a PDF', async () => {
    const b = buildAgreement(india);
    const docx = await agreementDocx(b, 'x');
    const pdf = await agreementPdf(b, 'x');
    expect(docx.subarray(0, 2).toString()).toBe('PK');
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    if (process.env.AGREEMENT_OUT) {
      const fs = await import('fs');
      fs.writeFileSync(`${process.env.AGREEMENT_OUT}/india.docx`, docx);
      fs.writeFileSync(`${process.env.AGREEMENT_OUT}/india.pdf`, pdf);
      fs.writeFileSync(`${process.env.AGREEMENT_OUT}/uae.pdf`, await agreementPdf(buildAgreement(uae), 'y'));
    }
  }, 30000);
});
