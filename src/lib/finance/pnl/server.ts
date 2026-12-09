/** Database side of P&L & Cashflow: the admin-only guard, and loading everything the page shows. */
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { requireAuth } from '@/lib/requireAuth';
import { kindsOf, type UploadKind } from './uploaders';
import { fyLabel, fyMonths, fyOf } from '@/lib/finance/ledgerMath';
import { istDayKey } from '@/lib/recurringSchedule';
import { computePnl } from './compute';
import { reviewDocs } from './docs';
import { key } from './sheet';

/** Admins only (company-wide money). Never for API tokens. Returns the admin's id and name. */
export async function requirePnl(): Promise<{ user: { id: string; name: string }; error: null } | { user: null; error: NextResponse }> {
  const g = await requireFinance('finance');
  if (g.error) return { user: null, error: g.error };
  if (!g.user.isAdmin) return { user: null, error: NextResponse.json({ error: 'P&L & Cashflow is for admins only.' }, { status: 403 }) };
  const u = await prisma.user.findUnique({ where: { id: g.user.id }, select: { name: true } });
  return { user: { id: g.user.id, name: u?.name ?? 'Admin' }, error: null };
}

/**
 * Who may send a weekly file: an admin (either kind), or a person ticked for that kind on their profile
 * (User.finUploads). The second group can upload and nothing else; the P&L stays admins-only.
 */
export async function requireUploader(): Promise<{ user: { id: string; name: string; kinds: UploadKind[] }; error: null } | { user: null; error: NextResponse }> {
  const deny = (error: string, status = 403) => ({ user: null, error: NextResponse.json({ error }, { status }) });
  if ((await headers()).get('authorization')) return deny('Not available with an API token.');
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  const row = await prisma.user.findUnique({ where: { id: a.user.id }, select: { name: true, isActive: true, finUploads: true } });
  if (!row?.isActive) return deny('You do not have access to this section.');
  const kinds: UploadKind[] = a.user.role === 'ADMIN' ? ['TALLY', 'BANK'] : kindsOf(row.finUploads);
  if (!kinds.length) return deny('You are not set up to upload finance files. Ask an admin.');
  return { user: { id: a.user.id, name: row.name ?? 'Team', kinds }, error: null };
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

  const [lines, vouchers, bank, uploads, settings, docs, tallyUploads] = await Promise.all([
    prisma.pnlLine.findMany({ where: { fy }, orderBy: { sortOrder: 'asc' } }),
    prisma.tallyVoucher.findMany({ select: { date: true, kind: true, party: true, amount: true, vchNo: true } }),
    prisma.bankTxn.findMany({ select: { account: true, date: true, seq: true, withdrawal: true, deposit: true, balance: true } }),
    prisma.finUpload.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { pnlIgnoredLedgers: true, pnlTallyFrom: true } }),
    prisma.finDoc.findMany({ orderBy: { date: 'desc' } }),
    prisma.finUpload.findMany({ where: { kind: 'TALLY' }, select: { from: true, to: true } }),
  ]);
  const ignored = settings?.pnlIgnoredLedgers ?? [];
  const tallyFrom = settings?.pnlTallyFrom ?? null;
  const shaped = lines.map((l) => ({ id: l.id, kind: l.kind, group: l.section, name: l.name, gstRate: l.gstRate, tdsRate: l.tdsRate, aliases: l.aliases, plan: planOf(l.plan), manual: planOf(l.actual) }));

  // Invoices and bills seen in mail fill the days no Tally upload covers yet; once Tally covers a day, Tally alone counts.
  const byLedger = new Map<string, (typeof shaped)[number]>();
  for (const l of shaped) for (const a of [l.name, ...l.aliases]) { const k = key(a); if (k && !byLedger.has(k)) byLedger.set(k, l); }
  const ranges = tallyUploads.flatMap((u) => (u.from && u.to ? [{ from: u.from, to: u.to }] : []));
  const { reviews, provisional } = reviewDocs({ docs, vouchers, ranges, bank, tallyFrom, lineOf: (p) => byLedger.get(key(p)) ?? null });
  const reviewOf = new Map(reviews.map((r) => [r.id, r]));
  const result = computePnl({ months, lines: shaped, vouchers: [...vouchers, ...provisional], bank, ignored, tallyFrom });
  const tallyThrough = vouchers.length ? vouchers.reduce((m, v) => (v.date > m ? v.date : m), '') : null;

  return {
    fy, fyLabel: fyLabel(fy), fys, months, today,
    lines: lines.map((l, i) => ({ ...result.lines[i], kind: l.kind, section: l.section, name: l.name, kam: l.kam, gstRate: l.gstRate, tdsRate: l.tdsRate, aliases: l.aliases })),
    monthly: result.monthly,
    receivables: result.receivables,
    unmapped: result.unmapped,
    ignored,
    balances: result.balances,
    bankTotal: result.bankTotal,
    tallyThrough,
    docs: docs.map((d) => {
      const r = reviewOf.get(d.id);
      return { id: d.id, kind: d.kind, date: d.date, party: d.party, amount: d.amount, docNo: d.docNo, subject: d.subject, sender: d.sender,
        state: r?.state ?? 'COUNTED', tallyDate: r?.tallyDate ?? null, paidOn: r?.paidOn ?? null, lineId: byLedger.get(key(d.party))?.id ?? null, at: d.createdAt.toISOString() };
    }),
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
