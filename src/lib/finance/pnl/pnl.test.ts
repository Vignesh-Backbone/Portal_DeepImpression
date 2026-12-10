import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readSheets, toDay, toMonth, toNum } from './sheet';
import { kindOf, parseDayBook } from './daybook';
import { parseBankStatement } from './bank';
import { readPlanWorkbook } from './plan';
import { computePnl, type LineLike } from './compute';
import { reviewDocs, sameDoc, type DocLike } from './docs';
import { periodLabel, rollup } from './periods';

const book = (sheets: Record<string, unknown[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return readSheets(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
};

describe('cell readers', () => {
  it('reads Indian dates, amounts and month headings', () => {
    expect(toDay('01/04/26')).toBe('2026-04-01');
    expect(toDay('1-Apr-2026')).toBe('2026-04-01');
    expect(toDay('15 Sep 26')).toBe('2026-09-15');
    expect(toDay('2026-04-30')).toBe('2026-04-30');
    expect(toDay(46113)).toBe('2026-04-01');
    expect(toDay('31/02/26')).toBeNull();
    expect(toNum('1,23,456.50')).toBe(123456.5);
    expect(toNum('(500)')).toBe(-500);
    expect(toNum('2,000.00 Dr')).toBe(-2000);
    expect(toNum('₹ 300 Cr')).toBe(300);
    expect(toNum('abc')).toBeNull();
    expect(toMonth('Apr-26')).toBe('2026-04');
    expect(toMonth('March 2027')).toBe('2027-03');
  });
});

describe('Tally Day Book', () => {
  const rows = [
    ['Backbone Consultancy'], ['Day Book'], ['1-Apr-26 to 30-Apr-26'], [],
    ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit Amount', 'Credit Amount'],
    ['1-Apr-26', 'Boat Lifestyle Pvt Ltd', 'Sales GST', 'BB/001', 59000, null],
    [null, 'Office Rent', 'Payment', '12', 200000, null],
    ['5-Apr-26', 'Boat Lifestyle Pvt Ltd', 'Receipt', '3', null, 53100],
    [null, 'Cancelled entry (cancelled)', 'Sales GST', 'BB/002', 1000, null],
    [null, 'narration line', null, null, null, null],
    [null, 'Grand Total', null, null, 259000, 53100],
  ];
  it('keeps voucher rows and carries the date down', () => {
    const d = parseDayBook(book({ 'Day Book': rows })[0].rows);
    expect(d.vouchers).toHaveLength(3);
    expect(d.vouchers[1]).toMatchObject({ date: '2026-04-01', kind: 'PAYMENT', party: 'Office Rent', amount: 200000, side: 'DR' });
    expect(d.vouchers[2]).toMatchObject({ date: '2026-04-05', kind: 'RECEIPT', amount: 53100, side: 'CR' });
    expect([d.from, d.to]).toEqual(['2026-04-01', '2026-04-05']);
  });
  it('names voucher types by their words', () => {
    expect(kindOf('Tax Invoice')).toBe('SALES');
    expect(kindOf('Credit Note')).toBe('CREDIT_NOTE');
    expect(kindOf('Purchase GST')).toBe('PURCHASE');
    expect(kindOf('Contra')).toBe('CONTRA');
  });
  it('refuses a file that is not a Day Book', () => {
    expect(() => parseDayBook([['Name', 'Amount'], ['x', 1]])).toThrow(/Day Book/);
  });
});

describe('bank statement', () => {
  it('reads an HDFC-style statement', () => {
    const s = parseBankStatement(book({ s: [
      ['HDFC BANK Ltd.'], ['Statement of account'], [],
      ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      ['01/04/26', 'NEFT CR-BOAT LIFESTYLE', 'N123', '01/04/26', null, '53,100.00', '5,53,100.00'],
      ['02/04/26', 'RENT APRIL', '000012', '02/04/26', '2,00,000.00', null, '3,53,100.00'],
      ['STATEMENT SUMMARY'],
    ] })[0].rows);
    expect(s.txns).toHaveLength(2);
    expect(s.txns[1]).toMatchObject({ withdrawal: 200000, deposit: 0, balance: 353100, ref: '000012' });
    expect(s.closing).toBe(353100);
  });
  it('reads newest-first statements with one amount and Dr/Cr', () => {
    const s = parseBankStatement([
      ['Txn Date', 'Description', 'Amount', 'Dr/Cr', 'Balance'],
      ['03-04-2026', 'UPI out', '500', 'DR', '9,500.00'],
      ['01-04-2026', 'Salary in', '10000', 'CR', '10,000.00'],
    ]);
    expect(s.txns.map((t) => t.date)).toEqual(['2026-04-01', '2026-04-03']);
    expect(s.txns[1]).toMatchObject({ withdrawal: 500, balance: 9500 });
    expect(s.closing).toBe(9500);
  });
});

describe('plan workbook', () => {
  it('reads Income and Expenses plan columns with their groups', () => {
    const months = ['Apr-26', null, null, 'May-26', null, null];
    const sheets = book({
      Income: [
        ['BACKBONE CONSULTANCY – FY27'], ['P&L Revenue = Base − TDS'],
        ['S.No', 'Client Name', 'KAM\nAssigned', 'Base', 'Service', 'GST\nRate %', 'TDS\nSection', 'TDS\nRate %', 'Client\nType', ...months],
        [null, null, null, null, null, null, null, null, null, 'Plan ₹\n(Base)', 'Actual ₹\n(Base)', 'Net Cash', 'Plan ₹\n(Base)', 'Actual ₹\n(Base)', 'Net Cash'],
        ['  ► E-Commerce Management'],
        [1, 'Boat -India', 'Keerthi', 50000, 'E-Com', 0.18, '194J', 0.1, 'Domestic', 50000, 50000, 45000, 60000, null, 0],
        [2, null, null, null, 'E-Com', 0.18, '194J', 0.1, 'Domestic', null, null, 0, null, null, 0],
        ['Sub-Total – E-Commerce', null, null, null, null, null, null, null, null, 50000],
        ['  ► Other Income'],
        [3, 'Nibit Warehouse', null, 28000, 'Other', 0.18, '194C', 0.02, 'Domestic', 28000, 28000, 27440, null, null, 0],
      ],
      Expenses: [
        ['EXPENSES'], [],
        ['S.No', 'Expense Category', 'Vendor / Description', 'GST %\n(ITC)', 'TDS\nSection', 'TDS %', 'Apr-26', null, 'May-26', null],
        [null, null, null, null, null, null, 'Plan ₹\n(Base)', 'Actual ₹\n(Base)', 'Plan ₹\n(Base)', 'Actual ₹\n(Base)'],
        ['  ► Office & Infrastructure'],
        [5, 'Office & Infrastructure', 'Office Rent (Landlord)', 0.18, '194I', 0.1, 230000, 200000, 200000, null],
        ['TOTAL EXPENSES', null, null, null, null, null, 230000],
      ],
    });
    const { fy, lines } = readPlanWorkbook(sheets);
    expect(fy).toBe(2026);
    expect(lines.map((l) => l.name)).toEqual(['Boat -India', 'Nibit Warehouse', 'Office Rent (Landlord)']);
    expect(lines[0]).toMatchObject({ kind: 'INCOME', group: 'E-Commerce Management', kam: 'Keerthi', gstRate: 0.18, tdsRate: 0.1, plan: { '2026-04': 50000, '2026-05': 60000 } });
    expect(lines[1].group).toBe('Other Income');
    expect(lines[2]).toMatchObject({ kind: 'EXPENSE', group: 'Office & Infrastructure', plan: { '2026-04': 230000, '2026-05': 200000 }, actual: { '2026-04': 200000 } });
    expect(lines[0].actual).toEqual({ '2026-04': 50000 });
  });
});

describe('plan workbook: year-total columns after March', () => {
  it('reads March from its own Plan column, not the "Ann Plan" next to it', () => {
    const sheets = book({
      Expenses: [
        ['S.No', 'Expense Category', 'Vendor / Description', 'GST % (ITC)', 'TDS Section', 'TDS %', 'Feb-27', null, 'Mar-27', null, 'FY27 Annual'],
        [null, null, null, null, null, null, 'Plan ₹ (Base)', 'Actual ₹ (Base)', 'Plan ₹ (Base)', 'Actual ₹ (Base)', 'Ann Plan (Base)', 'Ann Actual (Base)'],
        ['1', 'Office', 'Office Rent (Landlord)', '18%', '194I', '10%', 180000, null, 180000, null, 2202000, 1600000],
      ],
    });
    const { lines } = readPlanWorkbook(sheets);
    expect(lines[0].plan).toEqual({ '2027-02': 180000, '2027-03': 180000 });
  });
});

describe('P&L maths', () => {
  const months = ['2026-04', '2026-05'];
  const lines: LineLike[] = [
    { id: 'boat', kind: 'INCOME', group: 'E-Com', name: 'Boat -India', gstRate: 0.18, tdsRate: 0.1, aliases: ['Boat Lifestyle Pvt Ltd'], plan: { '2026-04': 50000 } },
    { id: 'rent', kind: 'EXPENSE', group: 'Office', name: 'Office Rent', gstRate: 0.18, tdsRate: 0.1, aliases: [], plan: { '2026-04': 200000 } },
    { id: 'saas', kind: 'EXPENSE', group: 'Tech', name: 'SaaS', gstRate: 0.18, tdsRate: 0, aliases: ['Zoho Corp'], plan: {} },
  ];
  const vouchers = [
    { date: '2026-04-01', kind: 'SALES', party: 'Boat Lifestyle Pvt Ltd', amount: 59000 },
    { date: '2026-04-10', kind: 'CREDIT_NOTE', party: 'Boat Lifestyle Pvt Ltd', amount: 5900 },
    { date: '2026-04-05', kind: 'RECEIPT', party: 'Boat Lifestyle Pvt Ltd', amount: 40000 },
    { date: '2026-04-02', kind: 'PAYMENT', party: 'Office Rent', amount: 200000 },
    { date: '2026-04-03', kind: 'PURCHASE', party: 'Zoho Corp', amount: 11800 },
    { date: '2026-04-20', kind: 'PAYMENT', party: 'Zoho Corp', amount: 11800 },
    { date: '2026-04-21', kind: 'SALES', party: 'New Client LLP', amount: 1180 },
    { date: '2026-04-22', kind: 'CONTRA', party: 'Cash', amount: 1000 },
  ];
  const bank = [
    { account: 'HDFC', date: '2026-04-01', seq: 0, withdrawal: 0, deposit: 40000, balance: 540000 },
    { account: 'HDFC', date: '2026-04-02', seq: 1, withdrawal: 200000, deposit: 0, balance: 340000 },
    { account: 'ICICI', date: '2026-03-31', seq: 0, withdrawal: 0, deposit: 100, balance: 1000 },
  ];
  const r = computePnl({ months, lines, vouchers, bank });

  it('takes income and bills before GST, and does not count a bill and its payment twice', () => {
    expect(r.lines.find((l) => l.id === 'boat')!.actual).toEqual({ '2026-04': 45000 });
    expect(r.lines.find((l) => l.id === 'rent')!.actual).toEqual({ '2026-04': 200000 });
    expect(r.lines.find((l) => l.id === 'saas')!.actual).toEqual({ '2026-04': 10000 });
    expect(r.monthly[0]).toMatchObject({ incomePlan: 50000, incomeActual: 45000, expensePlan: 200000, expenseActual: 210000, receipts: 40000 });
    expect(r.monthly[1].incomeActual).toBeNull(); // no Tally for May yet
  });
  it('lists ledgers that are not mapped yet, and leaves out ignored ones', () => {
    expect(r.unmapped).toEqual([{ ledger: 'New Client LLP', side: 'INCOME', count: 1, total: 1180, last: '2026-04-21' }]);
    expect(computePnl({ months, lines, vouchers, bank, ignored: ['new client llp'] }).unmapped).toEqual([]);
  });
  it('works out receivables and bank balances', () => {
    expect(r.receivables[0]).toMatchObject({ party: 'Boat Lifestyle Pvt Ltd', lineId: 'boat', invoiced: 53100, received: 40000, outstanding: 13100 });
    expect(r.balances).toEqual([
      { account: 'HDFC', balance: 340000, asOf: '2026-04-02', monthIn: 40000, monthOut: 200000 },
      { account: 'ICICI', balance: 1000, asOf: '2026-03-31', monthIn: 100, monthOut: 0 },
    ]);
    expect(r.bankTotal).toBe(341000);
  });
});

describe('workbook actuals before Tally', () => {
  it('uses the workbook for months before the cut-over and Tally after', () => {
    const months = ['2026-10', '2026-11', '2026-12'];
    const lines: LineLike[] = [{ id: 'boat', kind: 'INCOME', group: 'E', name: 'Boat', gstRate: 0.18, tdsRate: 0.1, aliases: [], plan: {}, manual: { '2026-10': 40000, '2026-11': 50000, '2026-12': 99999 } }];
    const vouchers = [
      { date: '2026-11-05', kind: 'SALES', party: 'Boat', amount: 11800 },   // ignored: November is from the workbook
      { date: '2026-12-05', kind: 'SALES', party: 'Boat', amount: 59000 },
      { date: '2026-11-07', kind: 'SALES', party: 'Old ledger', amount: 100 }, // not listed as unmatched before the cut-over
    ];
    const r = computePnl({ months, lines, vouchers, bank: [], tallyFrom: '2026-12' });
    expect(r.lines[0].actual).toEqual({ '2026-10': 40000, '2026-11': 50000, '2026-12': 50000 });
    expect(r.monthly.map((m) => m.incomeActual)).toEqual([40000, 50000, 50000]);
    expect(r.actualSource).toEqual(['WORKBOOK', 'WORKBOOK', 'TALLY']);
    expect(r.unmapped).toEqual([]);
  });
});

describe('GST and TDS per month', () => {
  it('works them out from each line\'s rates, for plan and actual', () => {
    const months = ['2026-11', '2026-12'];
    const lines: LineLike[] = [
      { id: 'a', kind: 'INCOME', group: 'E-Com', name: 'Domestic client', gstRate: 0.18, tdsRate: 0.1, aliases: [], plan: { '2026-11': 100000, '2026-12': 100000 }, manual: { '2026-11': 90000 } },
      { id: 'b', kind: 'INCOME', group: 'E-Com', name: 'Export client', gstRate: 0, tdsRate: 0, aliases: [], plan: { '2026-11': 50000 }, manual: { '2026-11': 50000 } },
      { id: 'c', kind: 'EXPENSE', group: 'Office', name: 'Rent', gstRate: 0.18, tdsRate: 0.1, aliases: [], plan: { '2026-11': 20000 }, manual: { '2026-11': 20000 } },
    ];
    const r = computePnl({ months, lines, vouchers: [], bank: [], tallyFrom: '2026-12' });
    expect(r.monthly[0].taxPlan).toEqual({ gstCharged: 18000, tdsByClients: 10000, gstOnBills: 3600, tdsOnVendors: 2000 });
    expect(r.monthly[0].taxActual).toEqual({ gstCharged: 16200, tdsByClients: 9000, gstOnBills: 3600, tdsOnVendors: 2000 });
    expect(r.monthly[1].taxActual).toBeNull(); // no Tally for December yet
  });
});

describe('invoices and bills seen in mail', () => {
  const lineOf = (p: string) => (/boat/i.test(p) ? { id: 'boat', gstRate: 0.18, tdsRate: 0.1 } : /rent/i.test(p) ? { id: 'rent', gstRate: 0, tdsRate: 0 } : null);
  const doc = (id: string, o: Partial<DocLike>): DocLike => ({ id, kind: 'SALES', date: '2026-12-08', party: 'Boat Lifestyle Pvt Ltd', amount: 59000, docNo: 'BB/26-27/101', ignored: false, ...o });
  const ranges = [{ from: '2026-11-29', to: '2026-12-05' }];
  const state = (r: ReturnType<typeof reviewDocs>, id: string) => r.reviews.find((x) => x.id === id)!.state;

  it('counts a captured invoice only while no Tally upload covers its date', () => {
    const r = reviewDocs({ docs: [doc('a', {}), doc('b', { date: '2026-12-03', docNo: 'BB/26-27/099', amount: 1180 })], vouchers: [], ranges, bank: [], lineOf });
    expect(state(r, 'a')).toBe('COUNTED');
    expect(state(r, 'b')).toBe('NOT_IN_TALLY');
    expect(r.provisional).toEqual([{ date: '2026-12-08', kind: 'SALES', party: 'Boat Lifestyle Pvt Ltd', amount: 59000, vchNo: 'BB/26-27/101' }]);
  });
  it('never adds it on top once Tally has the invoice, by number or by party, amount and date', () => {
    const vouchers = [
      { date: '2026-12-09', kind: 'SALES', party: 'Boat', amount: 59000, vchNo: 'BB/26-27/101' },
      { date: '2026-12-02', kind: 'PURCHASE', party: 'Office Rent', amount: 200000, vchNo: '14' },
    ];
    const docs = [doc('a', {}), doc('c', { kind: 'PURCHASE', party: 'Office rent', date: '2026-12-01', amount: 200000, docNo: 'INV-77' })];
    const r = reviewDocs({ docs, vouchers, ranges: [{ from: '2026-11-29', to: '2026-12-12' }], bank: [], lineOf });
    expect(r.reviews.map((x) => x.state)).toEqual(['IN_TALLY', 'IN_TALLY']);
    expect(r.provisional).toEqual([]);
    // the P&L therefore sees the Tally voucher alone
    const lines: LineLike[] = [{ id: 'boat', kind: 'INCOME', group: 'E-Com', name: 'Boat', gstRate: 0.18, tdsRate: 0.1, aliases: ['Boat Lifestyle Pvt Ltd'], plan: {} }];
    expect(computePnl({ months: ['2026-12'], lines, vouchers: [...vouchers, ...r.provisional], bank: [] }).lines[0].actual).toEqual({ '2026-12': 50000 });
  });
  it('one Tally voucher settles one captured invoice, not two', () => {
    const vouchers = [{ date: '2026-12-08', kind: 'SALES', party: 'Boat', amount: 59000, vchNo: null }];
    const docs = [doc('a', { docNo: null }), doc('b', { docNo: null, date: '2026-12-09' })];
    const r = reviewDocs({ docs, vouchers, ranges: [], bank: [], lineOf });
    expect(r.reviews.map((x) => x.state)).toEqual(['IN_TALLY', 'COUNTED']);
  });
  it('uses the bank only to mark it paid, in full or less TDS', () => {
    const bank = [{ date: '2026-12-20', withdrawal: 0, deposit: 54000 }, { date: '2026-12-01', withdrawal: 0, deposit: 59000 }];
    const r = reviewDocs({ docs: [doc('a', {})], vouchers: [], ranges: [], bank, lineOf });
    expect(r.reviews[0]).toMatchObject({ state: 'COUNTED', paidOn: '2026-12-20' }); // 59,000 less 10% TDS on 50,000; the 1 Dec deposit is before the invoice
    expect(r.provisional).toHaveLength(1);
  });
  it('leaves out ignored ones and months that use the workbook', () => {
    const r = reviewDocs({ docs: [doc('a', { ignored: true }), doc('b', { date: '2026-10-05', docNo: 'X1' })], vouchers: [], ranges: [], bank: [], tallyFrom: '2026-12', lineOf });
    expect(r.reviews.map((x) => x.state).sort()).toEqual(['IGNORED', 'WORKBOOK']);
    expect(r.provisional).toEqual([]);
  });
  it('treats the same invoice mailed twice as one', () => {
    expect(sameDoc(doc('a', {}), doc('b', { amount: 1, date: '2026-12-30' }))).toBe(true);          // same number and party
    expect(sameDoc(doc('a', { docNo: null }), doc('b', { docNo: 'BB/26-27/101' }))).toBe(true);    // no number on one: same party, date and amount
    expect(sameDoc(doc('a', {}), doc('b', { docNo: 'BB/26-27/102' }))).toBe(false);
    expect(sameDoc(doc('a', {}), doc('b', { kind: 'PURCHASE' }))).toBe(false);
  });
});

describe('weekly upload reminders', () => {
  it('knows a Monday in India time', async () => {
    const { isMonday } = await import('./uploaders');
    expect(isMonday('2026-12-14')).toBe(true);
    expect(isMonday('2026-12-09')).toBe(false);
  });
  it('keeps only the known kinds, in a fixed order', async () => {
    const { kindsOf } = await import('./uploaders');
    expect(kindsOf(['BANK', 'PLAN', 'TALLY'])).toEqual(['TALLY', 'BANK']);
    expect(kindsOf(undefined)).toEqual([]);
  });
  it('writes the reminder for the person and says how far the Desk already has', async () => {
    const { reminderFor } = await import('./uploaders');
    expect(reminderFor([], {})).toBeNull();
    const t = reminderFor(['TALLY'], { TALLY: '2026-11-30' })!;
    expect(t.title).toBe('Monday upload: Tally Day Book');
    expect(t.body).toContain('up to 30 Nov 2026');
    const b = reminderFor(['BANK'], {})!;
    expect(b.title).toBe('Monday upload: bank statements');
    expect(b.body).toContain('nothing uploaded yet');
    expect(reminderFor(['TALLY', 'BANK'], {})!.title).toBe('Monday upload: Tally Day Book and bank statements');
  });
});

describe('P&L by month, quarter and year', () => {
  const tax = (n: number) => ({ gstCharged: n, tdsByClients: 0, gstOnBills: 0, tdsOnVendors: 0 });
  const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
  const done = (i: number) => i < 8;   // actuals to November
  const data = {
    fy: 2026, months,
    monthly: months.map((month, i) => ({ month, incomePlan: 100, incomeActual: done(i) ? 90 : null, expensePlan: 50, expenseActual: done(i) ? 60 : null,
      taxPlan: tax(18), taxActual: done(i) ? tax(16) : null, receipts: null, payments: null, bankIn: null, bankOut: null })),
    lines: [{ id: 'a', plan: Object.fromEntries(months.map((m) => [m, 100])), actual: Object.fromEntries(months.filter((_, i) => done(i)).map((m) => [m, 90])) }],
    actualSource: months.map((_, i) => (i < 8 ? 'WORKBOOK' : 'TALLY')),
  };

  it('leaves months as they are', () => expect(rollup(data, 'month').months).toEqual(months));
  it('adds up quarters, with Q3 partial (Oct and Nov in, Dec not)', () => {
    const r = rollup(data, 'quarter');
    expect(r.months).toEqual(['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4']);
    expect(r.monthly.map((m) => [m.incomePlan, m.incomeActual, m.expenseActual])).toEqual([[300, 270, 180], [300, 270, 180], [300, 180, 120], [300, null, null]]);
    expect(r.coverage['2026-Q3']).toEqual([2, 3]);
    expect(r.monthly[2].taxActual).toEqual(tax(32));
    expect(r.monthly[3].taxActual).toBeNull();
    expect(r.lines[0].plan).toEqual({ '2026-Q1': 300, '2026-Q2': 300, '2026-Q3': 300, '2026-Q4': 300 });
    expect(r.lines[0].actual).toEqual({ '2026-Q1': 270, '2026-Q2': 270, '2026-Q3': 180 });
    expect(r.actualSource).toEqual(['WORKBOOK', 'WORKBOOK', 'TALLY', 'TALLY']);
  });
  it('adds up the year: full plan, actuals to date', () => {
    const r = rollup(data, 'fy');
    expect(r.months).toEqual(['2026-FY']);
    expect([r.monthly[0].incomePlan, r.monthly[0].incomeActual, r.coverage['2026-FY']]).toEqual([1200, 720, [8, 12]]);
  });
  it('names the periods', () => {
    expect(periodLabel('2026-Q3')).toBe('Q3 · Oct–Dec');
    expect(periodLabel('2026-FY')).toBe('FY 26-27');
    expect(periodLabel('2026-11')).toBeNull();
  });
});
