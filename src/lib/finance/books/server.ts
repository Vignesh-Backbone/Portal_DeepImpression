/** Database side of Finance: the guard, loading everything the pages show, and taking in an uploaded file. */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { headers } from 'next/headers';
import { requireFinance } from '@/lib/financeAccess';
import { requireAuth } from '@/lib/requireAuth';
import { canUploadFinance, hasModule } from '@/lib/finance/scope';
import { createAuditLog } from '@/lib/audit';
import { getStore } from '@/lib/finance/store';
import { fyLabel, fyMonths, fyOf } from '@/lib/finance/ledgerMath';
import { istDayKey } from '@/lib/recurringSchedule';
import { readSheets, type Rows } from '../pnl/sheet';
import { parseBankStatement, type BankStatement } from '../pnl/bank';
import { parseDayBook, type DayBook } from '../pnl/daybook';
import { CATEGORIES, categorise, type Rule } from './categories';
import { looksLikeRegister, monthFromFileName, monthTotals, parseSalaryRegister, shape, type Pair, type PayLine } from './payroll';
import { accountOf, statementCheck } from './statement';
import { dues } from './dues';
import { cashflow } from './cashflow';
import { dropRepeats, sameAccount } from './once';
import { settle, upcoming, type Bill } from './pending';
import { position } from './position';
import { isCovered } from '../pnl/docs';
import { STATUTORY, TRANSFER } from './categories';
import { accounts, breakdown, monthly, salaryChecks, tallySummary, type Line } from './summary';

export interface BooksUser { id: string; name: string }

/** The owner and the people he has named for Finance. Never an API token. */
export async function requireBooks(): Promise<{ user: BooksUser; error: null } | { user: null; error: NextResponse }> {
  const g = await requireFinance('finance');
  if (g.error) return { user: null, error: g.error };
  const u = await prisma.user.findUnique({ where: { id: g.user.id }, select: { name: true } });
  return { user: { id: g.user.id, name: u?.name ?? 'Finance' }, error: null };
}

/** Finance people, and the people given "upload only". `full` is false for the second group: they see only their own uploads. */
export async function requireUploader(): Promise<{ user: BooksUser; full: boolean; error: null } | { user: null; full: false; error: NextResponse }> {
  const no = (msg: string, status: number) => ({ user: null, full: false as const, error: NextResponse.json({ error: msg }, { status }) });
  if ((await headers()).get('authorization')) return no('Not available with an API token.', 403);
  const a = await requireAuth();
  if (a.error) return { user: null, full: false, error: a.error };
  const row = await prisma.user.findUnique({ where: { id: a.user.id }, select: { name: true, moduleAccess: true, isActive: true, email: true } });
  const u = { role: a.user.role, moduleAccess: row?.moduleAccess, email: row?.email };
  if (!row?.isActive || !canUploadFinance(u)) return no('You do not have access to this section.', 403);
  return { user: { id: a.user.id, name: row.name }, full: hasModule(u, 'finance'), error: null };
}

/** How an upload is shown in a list. */
export const uploadRow = (u: { id: string; kind: string; account: string | null; month: string | null; fileName: string; rows: number; replaced: number; from: string | null; to: string | null; uploadedByName: string; createdAt: Date; fileId: string | null }) =>
  ({ id: u.id, kind: u.kind, account: u.account, month: u.month, fileName: u.fileName, rows: u.rows, replaced: u.replaced, from: u.from, to: u.to, by: u.uploadedByName, at: u.createdAt.toISOString(), hasFile: !!u.fileId });

const pairs = (v: unknown): Pair[] =>
  Array.isArray(v) ? v.flatMap((p) => (Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'number' ? [[p[0], p[1]] as Pair] : [])) : [];

export async function loadBooks(fyParam?: number) {
  const today = istDayKey();
  const [bankAll, rules, payMonths, firstVch, lastVch, uploads] = await Promise.all([
    prisma.bankTxn.findMany({ select: { id: true, account: true, date: true, seq: true, narration: true, ref: true, withdrawal: true, deposit: true, balance: true } }),
    prisma.bankRule.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.payrollLine.findMany({ distinct: ['month'], select: { month: true } }),
    prisma.tallyVoucher.findFirst({ orderBy: { date: 'asc' }, select: { date: true } }),
    prisma.tallyVoucher.findFirst({ orderBy: { date: 'desc' }, select: { date: true } }),
    prisma.finUpload.findMany({ where: { kind: { in: ['BANK', 'TALLY', 'PAYROLL'] } }, orderBy: { createdAt: 'desc' }, take: 80 }),
  ]);

  // a line that sits under two account names is counted once
  const once = dropRepeats(bankAll);
  const bank = once.lines;

  // the financial years that have anything in them, and the one to show
  const days = [...bank.map((b) => b.date), ...payMonths.map((p) => `${p.month}-01`), ...(firstVch ? [firstVch.date] : []), ...(lastVch ? [lastVch.date] : [])];
  const fys = [...new Set([...days.map(fyOf), fyOf(today)])].sort();
  const fy = fyParam && fys.includes(fyParam) ? fyParam : fyOf(today);
  const months = fyMonths(fy);
  const inFy = (d: string) => d >= `${months[0]}-01` && d <= `${months[11]}-31`;

  const [pay, vouchers, typed, docs, tallyFiles, regular] = await Promise.all([
    prisma.payrollLine.findMany({ where: { month: { in: months } }, orderBy: [{ month: 'asc' }, { name: 'asc' }] }),
    prisma.tallyVoucher.findMany({ where: { date: { gte: `${months[0]}-01`, lte: `${months[11]}-31` } }, select: { date: true, kind: true, party: true, amount: true, vchNo: true } }),
    prisma.finDue.findMany({ where: { month: { in: months } } }),
    prisma.finDoc.findMany({ where: { ignored: false, date: { gte: `${months[0]}-01`, lte: `${months[11]}-31` } }, select: { kind: true, date: true, party: true, amount: true, docNo: true } }),
    prisma.finUpload.findMany({ where: { kind: 'TALLY' }, select: { from: true, to: true } }),
    prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { name: true, amount: true, nextRenewal: true, kind: true } }),
  ]);

  const ruleList: Rule[] = rules.map((r) => ({ match: r.match, category: r.category }));
  const all = bank.map((b) => ({ ...b, ...categorise(b, ruleList) }));
  const lines = all.filter((l) => inFy(l.date)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.account === b.account ? b.seq - a.seq : a.account.localeCompare(b.account)));
  const forMaths: Line[] = all; // balances need every line up to a month end, not only this year's

  const registers: Record<string, (PayLine & ReturnType<typeof shape>)[]> = {};
  for (const p of pay) {
    const l: PayLine = { code: p.code, name: p.name, days: p.days, earnings: pairs(p.earnings), deductions: pairs(p.deductions), extras: pairs(p.extras), employer: pairs(p.employer), gross: p.gross, net: p.net };
    (registers[p.month] ??= []).push({ ...l, ...shape(l) });
  }
  const totals = Object.entries(registers).map(([m, ls]) => monthTotals(m, ls));

  const dueList = dues(registers, all, months, typed.map((t) => ({ component: t.component, month: t.month, amount: t.amount, byName: t.byName })), today);

  // invoices and bills: Tally is the record; an invoice seen in mail counts only for dates no Day Book covers
  const ranges = tallyFiles.flatMap((t) => (t.from && t.to ? [{ from: t.from, to: t.to }] : []));
  const bills = (plus: string, minus: string): Bill[] => [
    ...vouchers.filter((v) => v.kind === plus || v.kind === minus).map((v) => ({ party: v.party, date: v.date, amount: v.kind === plus ? v.amount : -v.amount, no: v.vchNo, source: 'TALLY' as const })),
    ...docs.filter((d) => d.kind === plus && !isCovered(d.date, ranges)).map((d) => ({ party: d.party, date: d.date, amount: d.amount, no: d.docNo, source: 'MAIL' as const })),
  ];
  const notVendor = new Set(['Salaries', 'Bank charges', TRANSFER, ...STATUTORY]);
  const money = (l: (typeof all)[number], amount: number) => ({ date: l.date, amount, party: l.party, narration: l.narration });
  const lastPay = [...totals].sort((a, b) => (a.month < b.month ? 1 : -1))[0];
  const checks = salaryChecks(totals, forMaths);
  const lastCheck = lastPay ? checks.find((c) => c.month === lastPay.month) : undefined;
  const nextRun = lastCheck ? (() => { const [y, m] = lastCheck.month.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7); })() : null;
  // the next run is still to pay while no salary transfer shows from the last days of that month
  const nextPaid = nextRun ? all.some((l) => l.category === 'Salaries' && l.withdrawal > 0 && l.date >= `${nextRun}-27`) : true;
  const monthLabel = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const flow = cashflow(all, months);
  const tally = tallySummary(vouchers, months);
  const receive = settle(bills('SALES', 'CREDIT_NOTE'), all.filter((l) => l.deposit > 0 && l.category === 'Client receipts').map((l) => money(l, l.deposit)), today);
  const toCome = upcoming(dueList, regular, lastCheck && nextRun && nextRun <= today.slice(0, 7) && !nextPaid ? { month: lastCheck.month, expected: lastCheck.expected, paid: 0 } : null, today, monthLabel, bankAll.reduce((d, l) => (!d || l.date < d ? l.date : d), '') || null);
  const bankThrough = all.reduce((d, l) => (l.date > d ? l.date : d), '');

  return {
    fy, fyLabel: fyLabel(fy), fys, months, today,
    position: position({
      balance: accounts(forMaths).reduce((n, a) => n + (a.closing ?? 0), 0), asOf: bankThrough || null, today, months, dues: dueList,
      tally: tally.months, tallyThrough: lastVch?.date ?? null, upcoming: toCome, toReceive: receive.total, heldByMonth: receive.heldByMonth, monthLabel,
    }),
    repeats: { dropped: once.dropped, accounts: once.accounts },
    cashflow: flow,
    pending: {
      receive,
      pay: settle(bills('PURCHASE', 'DEBIT_NOTE'), all.filter((l) => l.withdrawal > 0 && !notVendor.has(l.category)).map((l) => money(l, l.withdrawal)), today),
      upcoming: toCome,
      tallyFrom: firstVch?.date ?? null, tallyThrough: lastVch?.date ?? null, bankThrough,
    },
    accounts: accounts(forMaths),
    lines,
    monthly: monthly(forMaths, months),
    breakdown: breakdown(lines),
    salaries: { months: checks, registers },
    dues: dueList,
    tally: { from: firstVch?.date ?? null, through: lastVch?.date ?? null, ...tally },
    rules: rules.map((r) => ({ id: r.id, match: r.match, category: r.category, by: r.byName })),
    categories: [...new Set([...CATEGORIES, ...rules.map((r) => r.category)])],
    uploads: uploads.map(uploadRow),
  };
}
export type BooksData = Awaited<ReturnType<typeof loadBooks>>;
export type BooksLine = BooksData['lines'][number];

// ── Taking in a file ──────────────────────────────────────────────────────────

type Read =
  | { kind: 'PAYROLL'; rows: Rows }
  | { kind: 'TALLY'; book: DayBook }
  | { kind: 'BANK'; rows: Rows; statement: BankStatement };

/** Works out which of the three files this is, from what is in it. */
export function readFinanceFile(bytes: Uint8Array): Read {
  let sheets: ReturnType<typeof readSheets>;
  try { sheets = readSheets(bytes); } catch { throw new Error('That file could not be opened as a spreadsheet.'); }
  for (const s of sheets) if (looksLikeRegister(s.rows)) return { kind: 'PAYROLL', rows: s.rows };
  for (const s of sheets) { try { return { kind: 'TALLY', book: parseDayBook(s.rows) }; } catch { /* not a Day Book */ } }
  for (const s of sheets) { try { return { kind: 'BANK', rows: s.rows, statement: parseBankStatement(s.rows) }; } catch { /* not a statement */ } }
  throw new Error('This file is not one the Desk knows. Upload a bank statement (Excel or CSV from net banking), a Razorpay salary register, or a Tally Day Book exported to Excel.');
}

export class NeedsAnswer extends Error {
  constructor(public need: 'month' | 'account', message: string) { super(message); }
}

const FOLDER: Record<string, string> = { BANK: 'Bank statements', PAYROLL: 'Salary registers', TALLY: 'Tally Day Books' };
const MIME = (name: string) => (/\.csv$/i.test(name) ? 'text/csv' : /\.xls$/i.test(name) ? 'application/vnd.ms-excel' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

/** Keeps the file as it was uploaded (Google Drive › Finance › Uploads). The numbers are already saved; a Drive problem never fails the upload. */
async function keepFile(uploadId: string, kind: string, name: string, bytes: Uint8Array): Promise<boolean> {
  try {
    const store = getStore();
    if (!(await store.ready()).ok) return false;
    const f = await store.save(['Uploads', FOLDER[kind] ?? 'Other'], name, MIME(name), Buffer.from(bytes));
    await prisma.finUpload.update({ where: { id: uploadId }, data: { fileId: f.id } });
    return true;
  } catch (e) { console.error('finance upload: file not kept', (e as Error).message); return false; }
}

/**
 * The account a statement belongs to. If its lines are already in the Desk under some name, it is that account,
 * whatever anyone called it: the lines are compared, not the names. When the file itself names the account
 * ("HDFC ••0464") and the Desk had it under another name ("HDFC"), the Desk's lines take the file's name, so one
 * account never lives under two names and a line is never counted twice.
 */
export async function resolveAccount(s: BankStatement, fromFile: string | null, typed: string): Promise<string | null> {
  const existing = await prisma.bankTxn.findMany({ where: { date: { gte: s.from, lte: s.to } }, select: { account: true, date: true, withdrawal: true, deposit: true, balance: true } });
  const known = sameAccount(existing, s.txns);
  if (!known) return typed || fromFile;
  if (fromFile && fromFile !== known) {
    await prisma.$transaction([
      prisma.bankTxn.updateMany({ where: { account: known }, data: { account: fromFile } }),
      prisma.finUpload.updateMany({ where: { kind: 'BANK', account: known }, data: { account: fromFile } }),
    ]);
    return fromFile;
  }
  return known;
}

/**
 * Saves one uploaded file. A new file replaces what it covers (that account's dates, that salary month, those Tally
 * dates), so an overlapping or corrected file never double counts.
 */
export async function takeUpload(user: BooksUser, file: { name: string; bytes: Uint8Array }, said: { month?: string; account?: string }) {
  const read = readFinanceFile(file.bytes);
  const base = { fileName: file.name, uploadedById: user.id, uploadedByName: user.name };

  if (read.kind === 'PAYROLL') {
    const month = said.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(said.month) ? said.month : monthFromFileName(file.name);
    if (!month) throw new NeedsAnswer('month', 'Which month is this salary register for? The file does not say.');
    const reg = parseSalaryRegister(read.rows);
    const t = monthTotals(month, reg.lines);
    const upload = await prisma.finUpload.create({ data: { ...base, kind: 'PAYROLL', month, rows: reg.lines.length, from: `${month}-01`, to: `${month}-01` } });
    const [del] = await prisma.$transaction([
      prisma.payrollLine.deleteMany({ where: { month } }),
      prisma.payrollLine.createMany({ data: reg.lines.map((l) => ({ ...l, month, uploadId: upload.id })) }),
    ]);
    await prisma.finUpload.update({ where: { id: upload.id }, data: { replaced: del.count } });
    await createAuditLog(user.id, 'FINANCE_PAYROLL_UPLOADED', upload.id, 'FinUpload', { [month]: { before: del.count, after: reg.lines.length } });
    const kept = await keepFile(upload.id, 'PAYROLL', file.name, file.bytes);
    return { kind: 'PAYROLL' as const, month, rows: reg.lines.length, replaced: del.count, gross: t.gross, net: t.net, problems: reg.problems, kept };
  }

  if (read.kind === 'TALLY') {
    const d = read.book;
    const upload = await prisma.finUpload.create({ data: { ...base, kind: 'TALLY', rows: d.vouchers.length, from: d.from, to: d.to } });
    const [del] = await prisma.$transaction([
      prisma.tallyVoucher.deleteMany({ where: { date: { gte: d.from, lte: d.to } } }),
      prisma.tallyVoucher.createMany({ data: d.vouchers.map((v) => ({ ...v, uploadId: upload.id })) }),
    ]);
    await prisma.finUpload.update({ where: { id: upload.id }, data: { replaced: del.count } });
    await createAuditLog(user.id, 'PNL_TALLY_UPLOADED', upload.id, 'FinUpload', { Vouchers: { before: del.count, after: d.vouchers.length } });
    const kept = await keepFile(upload.id, 'TALLY', file.name, file.bytes);
    return { kind: 'TALLY' as const, rows: d.vouchers.length, replaced: del.count, from: d.from, to: d.to, skipped: d.skipped, kept };
  }

  const s = read.statement;
  const account = await resolveAccount(s, accountOf(read.rows), (said.account ?? '').replace(/\s+/g, ' ').trim().slice(0, 60));
  if (!account) throw new NeedsAnswer('account', 'Which bank account is this statement for? The file does not say. Give it a short name, like "HDFC Current".');
  const check = statementCheck(read.rows, s);
  if (check && !check.ok) throw new Error(`This statement could not be read fully: the lines do not add up to the bank's own summary (opening ₹${check.opening}, closing ₹${check.closing}). Nothing was saved. Download the statement again as Excel and upload that.`);
  const upload = await prisma.finUpload.create({ data: { ...base, kind: 'BANK', account, rows: s.txns.length, from: s.from, to: s.to } });
  const [del] = await prisma.$transaction([
    prisma.bankTxn.deleteMany({ where: { account, date: { gte: s.from, lte: s.to } } }),
    prisma.bankTxn.createMany({ data: s.txns.map((t) => ({ ...t, account, uploadId: upload.id })) }),
  ]);
  await prisma.finUpload.update({ where: { id: upload.id }, data: { replaced: del.count } });
  await createAuditLog(user.id, 'PNL_BANK_UPLOADED', upload.id, 'FinUpload', { [account]: { before: del.count, after: s.txns.length } });
  const kept = await keepFile(upload.id, 'BANK', file.name, file.bytes);
  return { kind: 'BANK' as const, account, rows: s.txns.length, replaced: del.count, from: s.from, to: s.to, closing: s.closing, checked: !!check, kept };
}

/** Takes back an upload: removes the rows it added. Rows it replaced are not restored; upload the earlier file again for those. */
export async function removeUpload(user: BooksUser, id: string, ownOnly = false) {
  const upload = await prisma.finUpload.findUnique({ where: { id } });
  if (!upload || (ownOnly && upload.uploadedById !== user.id) || !['BANK', 'TALLY', 'PAYROLL'].includes(upload.kind)) return null;
  const del = upload.kind === 'TALLY' ? await prisma.tallyVoucher.deleteMany({ where: { uploadId: id } })
    : upload.kind === 'PAYROLL' ? await prisma.payrollLine.deleteMany({ where: { uploadId: id } })
    : await prisma.bankTxn.deleteMany({ where: { uploadId: id } });
  await prisma.finUpload.delete({ where: { id } });
  if (upload.fileId) await getStore().remove(upload.fileId).catch(() => undefined);
  await createAuditLog(user.id, 'PNL_UPLOAD_REMOVED', id, 'FinUpload', { [upload.fileName]: { before: del.count, after: 0 } });
  return { removed: del.count };
}
