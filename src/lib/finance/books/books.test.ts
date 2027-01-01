import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readSheets, type Rows } from '../pnl/sheet';
import { parseBankStatement } from '../pnl/bank';
import { categorise, partyOf, remarkOf, ruleTextFor } from './categories';
import { monthFromFileName, monthTotals, parseSalaryRegister, shape } from './payroll';
import { accountOf, statementCheck } from './statement';
import { accounts, breakdown, monthly, salaryChecks, tallySummary, type Line } from './summary';
import { dues, epfoCharges } from './dues';
import { afterReply, bankKey, dueQuestion } from './keys';
import type { PayLine } from './payroll';
import { dropRepeats, sameAccount } from './once';
import { cashflow } from './cashflow';
import { sameParty, settle, upcoming } from './pending';
import { gstIn, position } from './position';

// Everything here is made up: no real client, employee or bank data.
const csv = (text: string): Rows => readSheets(new TextEncoder().encode(text))[0].rows;
const sheet = (rows: unknown[][]): Rows => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet 1');
  return readSheets(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)[0].rows;
};
const out = (narration: string, withdrawal = 100) => ({ narration, withdrawal, deposit: 0 });
const inn = (narration: string, deposit = 100) => ({ narration, withdrawal: 0, deposit });

describe('reading a bank narration', () => {
  it('finds the party in each kind of HDFC narration', () => {
    expect(partyOf('NEFT CR-KKBK0000958-ACME TRADERS PRIVATE LIMITED-OUR COMPANY PVT LTD-KKBKH26091950978')).toBe('Acme Traders Private Limited');
    expect(partyOf('RTGS DR-IDFB0020101-PAYROLL PROVIDER LTD-NETBANK, MUM-HDFCR52026040290677741-SALARY MARCH')).toBe('Payroll Provider LTD');
    expect(partyOf('IMPS-609312175537-ACME TRADERS LLP-KKBK-XXXXXX1182-PENDING AMOUNT')).toBe('Acme Traders LLP');
    expect(partyOf('UPI-RAVI  K-9999999999@NYES-SBIN0007637-609164182364-ESTAMP')).toBe('Ravi K');
    expect(partyOf('50200089793020-TPT-HSA127 RENT APRIL26-CITY CO WORK')).toBe('City Co Work');
    expect(partyOf('FT - CR - 02102320003835 - SUNRISE ENERGY PRIVATE LIMITED')).toBe('Sunrise Energy Private Limited');
    expect(partyOf('FT- 3400097095-50200066481441 - GREEN FOODS PVT LTD -')).toBe('Green Foods PVT LTD');
    expect(partyOf('ME DC SI 403875XXXXXX0977 DESIGNTOOL INC.')).toBe('Designtool Inc.');
    expect(partyOf('POS 403875XXXXXX0977 609605034238 07APR26 10:59:56 560087 PHOTO SOFTWARE')).toBe('Photo Software');
    expect(partyOf('CHREUTV1HHIGB3/EPFO')).toBe('EPFO');
    expect(partyOf('GST/BANK REFERENCE NO: R2611172257537/CIN NO: HDFC26042900527678')).toBe('GST');
    expect(partyOf('K4UX674EAF52LNO3CE/PAYUAMAZON')).toBe('Amazon');
  });

  it('keeps the words typed with a transfer', () => {
    expect(remarkOf('NEFT DR-KKBK0008056-CITY CO WORK-NETBANK, MUM-HDFCH01065254316-JUNERENT')).toBe('JUNERENT');
    expect(remarkOf('50200089793020-TPT-HSA127 RENT APRIL26-CITY CO WORK')).toBe('HSA127 RENT APRIL26');
    expect(remarkOf('GST/BANK REFERENCE NO: R26/CIN NO: HDFC26')).toBeNull();
  });

  it('sorts payments and receipts into categories', () => {
    const cat = (l: { narration: string; withdrawal: number; deposit: number }) => categorise(l).category;
    expect(cat(out('RTGS DR-IDFB0020101-RAZORPAY SOFTWARE PRIVATE LIMITED-NETBANK, MUM-HDFCR5-SALARY'))).toBe('Salaries');
    expect(cat(out('CHREUTV1HHIGB3/EPFO'))).toBe('PF (EPFO)');
    expect(cat(out('GST/BANK REFERENCE NO: R26/CIN NO: HDFC26'))).toBe('GST');
    expect(cat(out('CBDT/BANK REFERENCE NO:K26/CIN NO:26HDFC/ONLINE'))).toBe('TDS & income tax');
    expect(cat(out('SYCVKEIWFLEWJG/RAZPGOVTOFKARNATAKAK'))).toBe('Professional tax');
    expect(cat(out('50200089793020-TPT-HSA127 RENT APRIL26-CITY CO WORK'))).toBe('Rent');
    expect(cat(out('ME DC SI 403875XXXXXX0977 DESIGNTOOL INC.'))).toBe('Software & card spends');
    expect(cat(out('DC INTL POS TXN MARKUP+ST 010426-EPR2709830865391'))).toBe('Bank charges');
    expect(cat(out('NEFT DR-ICIC0004894-SOME VENDOR PRIVATE LIMITED-NETBANK, MUM-HDFCH0-INVOICE 0394'))).toBe('Vendors & professionals');
    expect(cat(out('UPI-RAVI  K-9999999999@NYES-SBIN0007637-609164182364-ESTAMP'))).toBe('UPI payments');
    expect(cat(inn('NEFT CR-KKBK0000958-ACME TRADERS PRIVATE LIMITED-OUR COMPANY-KKBKH26'))).toBe('Client receipts');
    expect(cat(inn('NEFT CR-SBIN0000TBU-ITDTAX REFUND 2026-27 ABCDE1234F-OUR COMPANY-SBIN4'))).toBe('Tax refund');
    expect(cat(inn('CRV POS 403875******0977      TRAVELSITE'))).toBe('Refunds & reversals');
    expect(cat(inn('IMPS-610512995393-SISTER CONCERN-ICIC-XXXXXXXX0694-LOAN'))).toBe('Loans & owner funds');
  });

  it('lets a saved rule win, the longest match first', () => {
    const l = out('NEFT DR-KKBK0008056-CITY CO WORK-NETBANK, MUM-HDFCH01-INVOICE0281');
    expect(categorise(l).category).toBe('Vendors & professionals');
    const r = categorise(l, [{ match: 'CITY', category: 'Travel' }, { match: 'CITY CO WORK', category: 'Rent' }]);
    expect(r).toMatchObject({ category: 'Rent', byRule: true, party: 'City Co Work' });
    expect(ruleTextFor(l.narration)).toBe('CITY CO WORK');
  });
});

describe('bank statement', () => {
  const rows = sheet([
    ['HDFC BANK Ltd.   Statement of accounts'],
    ['M/S. EXAMPLE PVT LTD', '', '', '', 'Account No :50200000001234   CAGEN'],
    ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
    ['01/04/26', 'UPI-RAVI  K-9@NYES-SBIN0-609-ESTAMP', '0001', '01/04/26', 1000, '', 9000],
    ['02/04/26', 'NEFT CR-KKBK0-ACME TRADERS-EXAMPLE-KKBKH1', 'K1', '02/04/26', '', 5000, 14000],
    ['03/04/26', 'POS 403875XXXXXX0977 SHOP', '0002', '03/04/26', 300, '', 13700],
    ['04/04/26', 'POS 403875XXXXXX0977 SHOP', '0002', '04/04/26', -300, '', 14000], // the charge reversed
    ['STATEMENT SUMMARY  :-'],
    ['Opening Balance', '', '', '', 'Debits', 'Credits', 'Closing Bal'],
    [10000, '', '', '', 1000, 5000, 14000],
  ]);

  it('names the account and ties out to the bank’s own summary', () => {
    const s = parseBankStatement(rows);
    expect(accountOf(rows)).toBe('HDFC ••1234');
    expect(s.txns).toHaveLength(4);
    expect(s.txns[3]).toMatchObject({ withdrawal: 0, deposit: 300 }); // a negative withdrawal is money back
    expect(statementCheck(rows, s)).toMatchObject({ opening: 10000, closing: 14000, ok: true });
  });

  it('notices a statement that was not read fully', () => {
    const s = parseBankStatement(rows);
    expect(statementCheck(rows, { ...s, txns: s.txns.slice(0, 1) })?.ok).toBe(false);
    expect(statementCheck(rows.slice(0, 7), s)).toBeNull(); // no summary in the file: nothing to check against
  });
});

describe('salary register', () => {
  const register = csv([
    '"Employee ID",Name,"Working Days",Basic,DA,"House Rent Allowance","Special Allowance",LOP,Gratuity,"Gross Salary",PF(EE),VPF,PT,TDS,Gratuity,"Loan Emi",Travel,"Net Pay","Employer PF Contr."',
    '"EX01","Asha Example",31,20000,0,10000,8000,0,0,38000,-1800,0,-200,0,-962,0,0,35038,1800',
    '"EX02","Bala Sample",30,50000,0,25000,20000,-500,0,94500,-1800,0,-200,-5000,-2400,0,1200,86300,1800',
  ].join('\n'));

  it('reads each person, whatever columns the month has', () => {
    const { lines, problems } = parseSalaryRegister(register);
    expect(problems).toEqual([]);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ code: 'EX02', name: 'Bala Sample', days: 30, gross: 94500, net: 86300 });
    expect(lines[1].earnings).toContainEqual(['LOP', -500]);
    expect(lines[1].deductions).toEqual([['PF(EE)', 1800], ['PT', 200], ['TDS', 5000], ['Gratuity', 2400]]);
    expect(lines[1].extras).toEqual([['Travel', 1200]]);
    expect(shape(lines[1])).toEqual({ pf: 1800, tds: 5000, pt: 200, otherDeductions: 2400, onTop: 1200, employerPf: 1800 });
  });

  it('adds a month up, and says when a row does not add up', () => {
    const { lines } = parseSalaryRegister(register);
    expect(monthTotals('2026-07', lines)).toMatchObject({ people: 2, gross: 132500, net: 121338, tds: 5000, pt: 400, pf: 3600, employerPf: 3600, extras: 1200, cost: 137300 });
    const bad = csv('"Employee ID",Name,"Working Days",Basic,"Gross Salary",PT,"Net Pay"\n"EX01","Asha Example",31,20000,20000,-200,19000');
    expect(parseSalaryRegister(bad).problems[0]).toMatch(/Asha Example.*Net Pay says 19000/);
  });

  it('takes the month from the file name', () => {
    expect(monthFromFileName('EXAMPLE-PRIVATE-LIMITED_salary_register-2026-07-01 (3).csv')).toBe('2026-07');
    expect(monthFromFileName('register.csv')).toBeNull();
    expect(() => parseSalaryRegister(csv('Date,Narration\n01/04/26,hello'))).toThrow(/salary register/);
  });
});

describe('the overview maths', () => {
  const line = (date: string, seq: number, withdrawal: number, deposit: number, balance: number, category: string, party = 'X', account = 'A'): Line => ({ account, date, seq, withdrawal, deposit, balance, category, party });
  const lines = [
    line('2026-04-02', 0, 0, 5000, 15000, 'Client receipts', 'Acme'),
    line('2026-04-10', 1, 2000, 0, 13000, 'Rent', 'City Co Work'),
    line('2026-04-20', 2, 3000, 0, 10000, 'Own account transfer'),
    line('2026-05-02', 3, 4000, 0, 6000, 'Salaries', 'Payroll'),
    line('2026-05-03', 0, 0, 3000, 3000, 'Own account transfer', 'X', 'B'),
  ];

  it('works out each account’s opening and closing balance', () => {
    expect(accounts(lines)).toEqual([
      { account: 'A', from: '2026-04-02', to: '2026-05-02', lines: 4, opening: 10000, closing: 6000 },
      { account: 'B', from: '2026-05-03', to: '2026-05-03', lines: 1, opening: 0, closing: 3000 },
    ]);
  });

  it('leaves own-account transfers out of money in and out, but not out of the balance', () => {
    const m = monthly(lines, ['2026-04', '2026-05', '2026-06']);
    expect(m[0]).toMatchObject({ in: 5000, out: 2000, net: 3000, closing: 10000, has: true });
    expect(m[1]).toMatchObject({ in: 0, out: 4000, closing: 9000 });
    expect(m[2]).toMatchObject({ in: 0, out: 0, closing: 9000, has: false });
    const b = breakdown(lines);
    expect(b.out.map((s) => s.name)).toEqual(['Salaries', 'Rent']);
    expect(b.partiesIn).toEqual([{ name: 'Acme', amount: 5000, count: 1 }]);
  });

  it('puts a salary month beside what the bank sent to the payroll provider', () => {
    const t = { month: '2026-04', people: 2, gross: 5000, net: 3700, pf: 0, tds: 250, pt: 50, otherDeductions: 0, extras: 0, employerPf: 0, cost: 5000 };
    const [c] = salaryChecks([t], lines);
    expect(c).toMatchObject({ from: '2026-04-27', to: '2026-05-20', expected: 4000, paid: 4000, payments: 1, gap: 0 });
  });

  it('sums Tally by month and by party', () => {
    const t = tallySummary([
      { date: '2026-04-05', kind: 'SALES', party: 'Acme', amount: 1000 },
      { date: '2026-04-09', kind: 'CREDIT_NOTE', party: 'Acme', amount: 100 },
      { date: '2026-04-11', kind: 'PURCHASE', party: 'Vendor', amount: 400 },
      { date: '2025-04-11', kind: 'SALES', party: 'Old', amount: 999 },
    ], ['2026-04']);
    expect(t.count).toBe(3);
    expect(t.months[0]).toMatchObject({ sales: 900, purchases: 400 });
    expect(t.customers).toEqual([{ name: 'Acme', amount: 900, count: 2 }]);
  });
});

describe('payable against paid', () => {
  const person = (pf: number, pt: number, tds: number, gratuity = 0): PayLine => ({ code: 'EX', name: 'Asha Example', days: 30, earnings: [['Basic', 50000]], deductions: [['PF(EE)', pf], ['PT', pt], ['TDS', tds], ...(gratuity ? [['Gratuity', gratuity] as [string, number]] : [])], extras: [], employer: [['Employer PF Contr.', pf]], gross: 50000, net: 50000 - pf - pt - tds - gratuity });
  const pay = (date: string, category: string, withdrawal: number, seq = 1) => ({ date, seq, narration: `${category} ${date}`, withdrawal, category, party: category });
  const months = ['2026-06', '2026-07', '2026-08', '2026-09'];
  const registers = { '2026-07': [person(1800, 200, 1000, 962)], '2026-08': [person(1800, 200, 1000, 962)] };
  // PF wages 15,000: charges are ₹500 (the least) + ₹75
  const pfDue = 1800 + 1800 + 575;

  it('adds the EPFO charges to the two PF shares and finds the payment the month after', () => {
    expect(epfoCharges(30600)).toBe(2550);
    expect(epfoCharges(0)).toBe(0);
    const pf = dues(registers, [pay('2026-07-10', 'PF (EPFO)', 4100), pay('2026-08-14', 'PF (EPFO)', pfDue), pay('2026-09-12', 'PF (EPFO)', pfDue - 500)], months, [], '2026-12-01').find((c) => c.key === 'PF')!;
    expect(pf.rows.map((r) => [r.month, r.due, r.paid, r.status])).toEqual([
      ['2026-06', null, 4100, 'PAID_ONLY'], // before the first register: paid, nothing to compare
      ['2026-07', pfDue, pfDue, 'MATCHED'],
      ['2026-08', pfDue, pfDue - 500, 'SHORT'],
    ]);
    expect(pf.open).toBe(1);
    expect(pf.rows[1].parts).toEqual([['Employee share', 1800], ['Employer share', 1800], ['EPFO charges (worked out)', 575]]);
  });

  it('gives a late payment to the oldest unpaid month, and tells unpaid from not yet due', () => {
    const pt = (today: string) => dues(registers, [pay('2026-09-12', 'Professional tax', 200)], months, [], today).find((c) => c.key === 'PT')!;
    expect(pt('2026-12-01').rows.map((r) => [r.month, r.paid, r.status])).toEqual([['2026-07', 200, 'MATCHED'], ['2026-08', 0, 'NOT_SEEN']]);
    expect(pt('2026-09-15').rows[1].status).toBe('NOT_DUE');
  });

  it('keeps salary TDS and held-back amounts apart from what the bank shows', () => {
    const list = dues(registers, [], months, [], '2026-12-01');
    expect(list.find((c) => c.key === 'TDS_SALARY')).toMatchObject({ due: 2000, bank: false });
    expect(list.find((c) => c.key === 'HELD_Gratuity')?.rows.map((r) => [r.due, r.status])).toEqual([[962, 'HELD'], [962, 'HELD']]);
  });

  it('compares GST with a typed-in payable, and only shows what was paid without one', () => {
    const gst = dues({}, [pay('2026-07-20', 'GST', 5000), pay('2026-08-20', 'GST', 7000), pay('2026-06-20', 'GST', 900)], months, [{ component: 'GST', month: '2026-07', amount: 6500, byName: 'Asha' }], '2026-12-01').find((c) => c.key === 'GST')!;
    expect(gst.rows.map((r) => [r.month, r.due, r.paid, r.status])).toEqual([['2026-06', null, 5000, 'PAID_ONLY'], ['2026-07', 6500, 7000, 'OVER']]);
    expect(gst.rows[1].typedBy).toBe('Asha');
    expect(gst.earlier.map((p) => p.amount)).toEqual([900]); // paid in June, for a month before the year shown
    expect(dueQuestion('GST', 'July 2026', gst.rows[1], (n) => `₹${n}`)).toMatch(/₹6500 is payable, but ₹7000 was paid.*extra ₹500/);
  });

  it('names a bank line the same way after a statement is uploaded again, and marks who answers', () => {
    const l = { account: 'HDFC ••1234', date: '2026-09-09', withdrawal: 100, deposit: 0, ref: ' R1 ', narration: 'NEFT DR X' };
    expect(bankKey(l)).toBe(bankKey({ ...l, ref: 'R1' }));
    expect(bankKey({ ...l, ref: null })).toContain('NEFT DR X');
    expect(afterReply({ toId: 'a', status: 'OPEN' }, 'a')).toBe('ANSWERED');
    expect(afterReply({ toId: 'a', status: 'ANSWERED' }, 'b')).toBe('OPEN');
  });
});


describe('counting each bank line once', () => {
  const l = (account: string, date: string, withdrawal: number, deposit: number, balance: number | null) => ({ account, date, withdrawal, deposit, balance });
  const old = [l('HDFC', '2026-11-01', 100, 0, 900), l('HDFC', '2026-11-02', 0, 500, 1400), l('HDFC', '2026-11-03', 200, 0, 1200)];
  const fresh = [{ date: '2026-10-31', withdrawal: 0, deposit: 1000, balance: 1000 }, ...old.map(({ account: _a, ...x }) => x), { date: '2026-11-04', withdrawal: 50, deposit: 0, balance: 1150 }];

  it('knows a statement is an account already in the Desk, whatever it was called, even when neither end matches', () => {
    expect(sameAccount(old, fresh)).toBe('HDFC');
    expect(sameAccount([l('ICICI', '2026-11-01', 100, 0, 5000)], fresh)).toBeNull(); // same amount, another balance: another account
    expect(sameAccount([...old.slice(0, 1), l('HDFC', '2026-11-09', 1, 0, 7)], fresh)).toBeNull(); // one shared line of two is not enough
    expect(sameAccount(old.slice(0, 2), fresh)).toBe('HDFC'); // every line that account has in those dates
  });

  it('keeps a line that sits under two account names once, under the fuller account', () => {
    const both = [...old, ...fresh.map((x) => ({ ...x, account: 'HDFC ••1234' }))];
    const r = dropRepeats(both);
    expect(r).toMatchObject({ dropped: 3, accounts: ['HDFC'] });
    expect(r.lines.every((x) => x.account === 'HDFC ••1234')).toBe(true);
    expect(dropRepeats([l('A', '2026-11-01', 100, 0, null), l('B', '2026-11-01', 100, 0, null)]).dropped).toBe(0); // no balance: cannot be sure
  });
});

describe('cash flow statement', () => {
  const b = (date: string, seq: number, withdrawal: number, deposit: number, balance: number, category: string) => ({ account: 'HDFC', date, seq, withdrawal, deposit, balance, category });
  const lines = [
    b('2026-04-02', 1, 0, 5000, 15000, 'Client receipts'), b('2026-04-10', 2, 3000, 0, 12000, 'Salaries'), b('2026-04-20', 3, 1000, 0, 11000, 'GST'),
    b('2026-05-03', 4, 0, 2000, 13000, 'Loans & owner funds'), b('2026-05-09', 5, 500, 0, 12500, 'Rent'), b('2026-05-10', 6, 700, 0, 11800, 'Own account transfer'),
  ];

  it('opens, moves and closes each month, and ties to the bank', () => {
    const c = cashflow(lines, ['2026-04', '2026-05', '2026-06']);
    expect(c.months).toEqual(['2026-04', '2026-05']);
    expect(c.opening).toEqual([10000, 11000]);
    expect(c.closing).toEqual([11000, 11800]);
    expect(c.sections.map((s) => [s.key, s.values])).toEqual([['IN', [5000, 0]], ['PEOPLE', [-3000, 0]], ['TAXES', [-1000, 0]], ['RUNNING', [0, -500]], ['FUNDING', [0, 2000]]]);
    expect(c.operations).toEqual([1000, -500]);
    expect(c.net).toEqual([1000, 1500]);
    expect(c.unexplained).toEqual([0, -700]); // the transfer to another own account, whose statement is not uploaded
  });
});

describe('pending to receive and to pay', () => {
  const bill = (party: string, date: string, amount: number, no: string | null = null) => ({ party, date, amount, no, source: 'TALLY' as const });
  const got = (party: string, date: string, amount: number) => ({ party, date, amount, narration: party });

  it('reads a bank name cut short as the same party', () => {
    expect(sameParty('Acme Naturals Private Limited', 'ACME NATURALS PRIV')).toBe(true);
    expect(sameParty('Acme Naturals Pvt Ltd', 'Acme Foods Pvt Ltd')).toBe(false);
    expect(sameParty('Brita India Pvt Ltd', 'Brita')).toBe(true);
    expect(sameParty('Sri Krishna Sweets', 'Sri Lakshmi Stores')).toBe(false);
  });

  it('matches one receipt to one invoice, allows for TDS, and never uses a receipt from before the invoice', () => {
    const side = settle(
      [bill('Acme Naturals Pvt Ltd', '2026-12-01', 118000, 'A1'), bill('Acme Naturals Pvt Ltd', '2026-12-05', 118000, 'A2'), bill('Zed Traders', '2026-12-03', 59000, 'Z1'), bill('Zed Traders', '2026-12-04', -9000)],
      [got('ACME NATURALS PRIV', '2026-12-10', 116000), got('ACME NATURALS PRIV', '2026-11-20', 118000), got('ZED TRADERS', '2026-12-12', 20000)],
      '2026-12-25',
    );
    const acme = side.parties.find((p) => p.party.startsWith('Acme'))!;
    expect(acme.bills.map((x) => [x.no, x.state, x.left])).toEqual([['A1', 'PAID', 0], ['A2', 'OPEN', 118000]]); // ₹1,16,000 = the invoice less 2% TDS on ₹1,00,000
    const zed = side.parties.find((p) => p.party === 'Zed Traders')!;
    expect(zed.bills[0]).toMatchObject({ state: 'PART', settled: 20000, left: 30000 }); // ₹59,000 − ₹20,000 received − ₹9,000 credit note
    expect(side.total).toBe(148000);
    expect(side.ageing).toEqual([148000, 0, 0, 0]);
  });

  it('lists taxes not yet paid, regular payments soon, and the next salary run as an estimate', () => {
    const row = (month: string, due: number, paid: number, status: string) => ({ month, key: `due:PT:${month}`, due, parts: [], typedBy: null, paid, payments: [], gap: paid - due, status });
    const list = upcoming(
      [{ key: 'PT', name: 'Professional tax', how: '', source: 'REGISTER', bank: true, earlier: [], due: 0, paid: 0, open: 1, rows: [row('2026-10', 3200, 0, 'NOT_SEEN'), row('2026-11', 3000, 3000, 'MATCHED')] } as never],
      [{ name: 'Office rent', amount: 50000, nextRenewal: '2027-01-05', kind: 'RENT' }, { name: 'Far away', amount: 1, nextRenewal: '2027-06-01', kind: null }],
      { month: '2026-11', expected: 900000, paid: 0 }, '2026-12-25', (m) => m,
    );
    const withRun = upcoming([], [{ name: 'Team salaries', amount: 950000, nextRenewal: '2026-12-31', kind: 'OTHER' }], { month: '2026-11', expected: 900000, paid: 0 }, '2026-12-25', (m) => m);
    expect(withRun.map((u) => u.kind)).toEqual(['REGULAR']); // already in Regular payments: not added again as an estimate
    expect(list.map((u) => [u.kind, u.amount, u.due, u.overdue, u.estimate])).toEqual([
      ['TAX', 3200, '2026-11-20', true, false], ['SALARY', 900000, '2027-01-01', false, true], ['REGULAR', 50000, '2027-01-05', false, false],
    ]);
  });
});

describe('cash available for day to day', () => {
  const row = (month: string, due: number | null, paid: number, status: string) => ({ month, key: `due:X:${month}`, due, parts: [], typedBy: null, paid, payments: [], gap: null, status });
  const comp = (key: string, name: string, rows: ReturnType<typeof row>[], bank = true) => ({ key, name, how: '', source: 'REGISTER', bank, earlier: [], due: 0, paid: 0, open: 0, rows }) as never;
  const months = ['2026-10', '2026-11', '2026-12'];
  const p = position({
    balance: 500000, asOf: '2026-12-23', today: '2026-12-25', months,
    dues: [
      comp('PF', 'Provident fund', [row('2026-10', 40000, 40000, 'MATCHED'), row('2026-11', 42000, 42000, 'MATCHED'), row('2026-12', null, 0, 'NO_FIGURE')]),
      comp('GST', 'GST', [row('2026-10', null, 150000, 'NO_FIGURE'), row('2026-11', 90000, 0, 'NOT_SEEN'), row('2026-12', null, 0, 'NO_FIGURE')]),
      comp('TDS_OTHER', 'TDS on vendors', [row('2026-10', null, 20000, 'NO_FIGURE'), row('2026-11', null, 30000, 'NO_FIGURE'), row('2026-12', null, 0, 'NO_FIGURE')]),
      comp('TDS_SALARY', 'TDS on salaries', [row('2026-11', 35000, 0, 'MATCHED')], false),
    ],
    tally: [{ month: '2026-10', sales: 0, purchases: 0 }, { month: '2026-11', sales: 0, purchases: 0 }, { month: '2026-12', sales: 1180000, purchases: 118000 }], tallyThrough: '2026-12-21',
    upcoming: [
      { kind: 'TAX', name: 'GST · November 2026', amount: 90000, due: '2026-12-20', note: 'No payment seen in the bank', overdue: true, estimate: false },
      { kind: 'REGULAR', name: 'Office rent', amount: 50000, due: '2026-12-31', note: 'Rent', overdue: false, estimate: false },
    ],
    toReceive: 300000, heldByMonth: { '2026-12': 2000 }, monthLabel: (m) => m,
  });

  it('keeps aside what the documents say is owed, and estimates the month not closed yet', () => {
    expect(gstIn(118000)).toBe(18000);
    expect(p.aside.map((a) => [a.name, a.amount, a.basis, a.due])).toEqual([
      ['GST · November 2026', 90000, 'ACTUAL', '2026-12-20'],          // typed-in return figure, not paid
      ['TDS on vendors · 2026-12', 25000, 'ESTIMATE', '2027-01-07'], // average of the two months paid
      ['Provident fund · 2026-12', 42000, 'ESTIMATE', '2027-01-15'], // same as the last register
      ['GST · 2026-12', 162000, 'ESTIMATE', '2027-01-20'],        // 18% inside sales less 18% inside purchases
    ]);
    expect(p.asideTotal).toBe(319000);
    expect(p.free).toBe(181000);
  });

  it('then shows what is due out and expected in, without touching the free figure', () => {
    expect(p).toMatchObject({ outTotal: 50000, afterOut: 131000, expectedIn: 300000, afterAll: 431000 });
  });

  it('lays GST, TDS and PF by the month they belong to, and always shows the rows that need a figure', () => {
    const by = Object.fromEntries(p.taxes.map((r) => [r.name, r.values]));
    expect(p.taxMonths).toEqual(months);
    expect(by['GST paid']).toEqual([150000, null, null]);
    expect(by['GST payable, as per the return']).toEqual([null, 90000, null]);
    expect(by['GST inside our invoices']).toEqual([null, null, 180000]);
    expect(by['TDS clients held back on our invoices']).toEqual([null, null, 2000]);
    expect(by['TDS we took off salaries']).toEqual([null, 35000, null]);
  });

  it('records the TDS a client held back when an invoice is settled short', () => {
    const side = settle([{ party: 'Acme Naturals Pvt Ltd', date: '2026-12-01', amount: 118000, no: 'A1', source: 'TALLY' }], [{ party: 'ACME NATURALS', date: '2026-12-10', amount: 116000, narration: '' }], '2026-12-25');
    expect(side).toMatchObject({ heldBack: 2000, heldByMonth: { '2026-12': 2000 }, total: 0 });
    expect(side.parties[0]).toMatchObject({ billed: 118000, settled: 116000, left: 0 });
  });
});

describe('free cash: only what is owed as of the bank statement', () => {
  const row = (month: string, due: number | null, paid: number, status: string) => ({ month, key: `due:PF:${month}`, due, parts: [], typedBy: null, paid, payments: [], gap: null, status });
  const pf = (rows: ReturnType<typeof row>[]) => ({ key: 'PF', name: 'Provident fund', how: '', source: 'REGISTER', bank: true, earlier: [], due: 0, paid: 0, open: 0, rows }) as never;

  it('does not keep aside a month that began after the last bank statement day', () => {
    const p = position({
      balance: 100000, asOf: '2026-12-23', today: '2027-01-01', months: ['2026-11', '2026-12', '2027-01'],
      dues: [pf([row('2026-11', 42000, 42000, 'MATCHED'), row('2026-12', null, 0, 'NO_FIGURE'), row('2027-01', null, 0, 'NO_FIGURE')])],
      tally: [], tallyThrough: null, upcoming: [], toReceive: 0, heldByMonth: {}, monthLabel: (m) => m,
    });
    expect(p.aside.map((a) => a.name)).toEqual(['Provident fund · 2026-12']);
    expect(p.free).toBe(58000);
  });

  it('does not call a tax unpaid when the bank statement does not reach the month it was paid in', () => {
    const list = [pf([row('2026-02', 64800, 0, 'NOT_SEEN'), row('2026-03', 64800, 0, 'NOT_SEEN')])];
    const names = (from: string | null) => upcoming(list, [], null, '2027-01-01', (m) => m, from).map((u) => u.name);
    expect(names('2026-04-01')).toEqual(['Provident fund · 2026-03']); // March is paid in April, which the bank covers
    expect(names(null)).toHaveLength(2);
  });
});
