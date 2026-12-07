/** Database side of P&L & Cashflow: the admin-only guard, and loading everything the page shows. */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { fyLabel, fyMonths, fyOf } from '@/lib/finance/ledgerMath';
import { istDayKey } from '@/lib/recurringSchedule';
import { computePnl } from './compute';

/** Admins only (company-wide money). Never for API tokens. Returns the admin's id and name. */
export async function requirePnl(): Promise<{ user: { id: string; name: string }; error: null } | { user: null; error: NextResponse }> {
  const g = await requireFinance('finance');
  if (g.error) return { user: null, error: g.error };
  if (!g.user.isAdmin) return { user: null, error: NextResponse.json({ error: 'P&L & Cashflow is for admins only.' }, { status: 403 }) };
  const u = await prisma.user.findUnique({ where: { id: g.user.id }, select: { name: true } });
  return { user: { id: g.user.id, name: u?.name ?? 'Admin' }, error: null };
}

export const planOf = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (/^\d{4}-\d{2}$/.test(k) && typeof n === 'number' && Number.isFinite(n)) out[k] = n;
  return out;
};

export async function loadPnl(fyParam?: number) {
  const fys = (await prisma.pnlLine.findMany({ distinct: ['fy'], select: { fy: true } })).map((r) => r.fy).sort();
  const today = istDayKey();
  const fy = fyParam && Number.isInteger(fyParam) ? fyParam : fys.includes(fyOf(today)) ? fyOf(today) : (fys[fys.length - 1] ?? fyOf(today));
  const months = fyMonths(fy);

  const [lines, vouchers, bank, uploads, settings] = await Promise.all([
    prisma.pnlLine.findMany({ where: { fy }, orderBy: { sortOrder: 'asc' } }),
    prisma.tallyVoucher.findMany({ select: { date: true, kind: true, party: true, amount: true } }),
    prisma.bankTxn.findMany({ select: { account: true, date: true, seq: true, withdrawal: true, deposit: true, balance: true } }),
    prisma.finUpload.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { pnlIgnoredLedgers: true, pnlTallyFrom: true } }),
  ]);
  const ignored = settings?.pnlIgnoredLedgers ?? [];
  const tallyFrom = settings?.pnlTallyFrom ?? null;
  const shaped = lines.map((l) => ({ id: l.id, kind: l.kind, group: l.section, name: l.name, gstRate: l.gstRate, tdsRate: l.tdsRate, aliases: l.aliases, plan: planOf(l.plan), manual: planOf(l.actual) }));
  const result = computePnl({ months, lines: shaped, vouchers, bank, ignored, tallyFrom });

  return {
    fy, fyLabel: fyLabel(fy), fys, months, today,
    lines: lines.map((l, i) => ({ ...result.lines[i], kind: l.kind, section: l.section, name: l.name, kam: l.kam, gstRate: l.gstRate, tdsRate: l.tdsRate, aliases: l.aliases })),
    monthly: result.monthly,
    receivables: result.receivables,
    unmapped: result.unmapped,
    ignored,
    balances: result.balances,
    bankTotal: result.bankTotal,
    tallyThrough: result.tallyThrough,
    tallyFrom,
    actualSource: result.actualSource,
    accounts: [...new Set(bank.map((b) => b.account))].sort(),
    uploads: uploads.map((u) => ({ id: u.id, kind: u.kind, account: u.account, fileName: u.fileName, rows: u.rows, replaced: u.replaced, from: u.from, to: u.to, by: u.uploadedByName, at: u.createdAt.toISOString() })),
  };
}
export type PnlData = Awaited<ReturnType<typeof loadPnl>>;

const MAX_BYTES = 4 * 1024 * 1024;

/** The uploaded spreadsheet from a form post (field "file"): .xlsx, .xls or .csv, up to 4 MB. */
export async function readUpload(req: Request): Promise<{ form: FormData; name: string; bytes: Uint8Array } | { error: NextResponse }> {
  const bad = (msg: string) => ({ error: NextResponse.json({ error: msg }, { status: 400 }) });
  let form: FormData;
  try { form = await req.formData(); } catch { return bad('Choose a file to upload.'); }
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return bad('Choose a file to upload.');
  if (file.size > MAX_BYTES) return bad('That file is over 4 MB. Export a shorter period and try again.');
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return bad('Upload an Excel (.xlsx or .xls) or CSV file.');
  return { form, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}
