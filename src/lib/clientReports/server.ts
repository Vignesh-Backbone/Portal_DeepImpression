import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';
import { canManageClient } from '@/lib/clientAccess';
import { createAuditLog } from '@/lib/audit';
import { isStaging, siteUrl } from '@/lib/env';
import { decryptSecret, encryptSecret } from '@/lib/vault/crypto';
import { downloadFile, driveSetup, ensureFolder, uploadFile } from '@/lib/google/drive';
import { folderNameFor } from '@/lib/clientDrive';
import {
  COSTS_GRACE_HOURS, PIECE_MAX, UPLOAD_MINUTES, hashToken, linkState, looksLikeHtml, looksLikeXlsx, mimeOf, newToken, readView, reportsEnabled, reportsOnly, signView,
  type FileKind, type PlannedFile,
} from './rules';

// Client reports: everything that touches the database, the files and who may do what.

export const reportSecret = (): string => {
  const s = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is not set.');
  return s;
};

export const enabledFor = (clientName: string) => reportsEnabled(clientName, process.env.CLIENT_REPORTS_CLIENTS, isStaging());

export const clientLink = (token: string) => `${siteUrl()}/r/${token}`;
export const uploadAddress = (token: string) => `${siteUrl()}/api/client-reports/upload/${token}`;
export const previewAddress = (versionId: string) => `${siteUrl()}/api/client-reports/versions/${versionId}/preview`;
export const viewPath = (token: string, versionId: string, preview: boolean, name = 'index.html', minutes?: number) =>
  `/r/${token}/v/${signView(versionId, preview, reportSecret(), Date.now(), minutes)}/${encodeURIComponent(name)}`;

/** Does this client's own page show its reports and nothing else? Only a client that has Reports can. */
export const reportsOnlyFor = (clientName: string) => enabledFor(clientName) && reportsOnly(clientName, process.env.CLIENT_REPORTS_ONLY_CLIENTS);

/** What a signed-in client may open: its own reports that have a published version. Never a draft, never an archived one. */
export async function publishedReportsOf(client: { id: string; name: string }) {
  if (!enabledFor(client.name)) return [];
  const reports = await prisma.clientReport.findMany({ where: { clientId: client.id, status: 'ACTIVE', currentVersionId: { not: null } }, select: { id: true, title: true, brand: true, currentVersionId: true }, orderBy: { createdAt: 'asc' } });
  const versions = await prisma.clientReportVersion.findMany({ where: { id: { in: reports.map((r) => r.currentVersionId as string) } }, select: { id: true, dataUpTo: true, publishedAt: true } });
  return reports.map((r) => { const v = versions.find((x) => x.id === r.currentVersionId); return { id: r.id, title: r.title, brand: r.brand, versionId: r.currentVersionId as string, dataUpTo: v?.dataUpTo ?? null, publishedAt: v?.publishedAt ?? null }; });
}

const json = (error: string, status: number) => NextResponse.json({ error }, { status });
export const notFound = () => json('There is no report here.', 404);
export const managersOnly = () => json('Only an admin or this client\'s account lead can do this.', 403);

type ClientRow = { id: string; name: string; accountLeadId: string | null };
type Ctx = { user: AuthenticatedUser; client: ClientRow; canManage: boolean };

async function clientCtx(user: AuthenticatedUser, clientId: string): Promise<Ctx | NextResponse> {
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, accountLeadId: true } });
  // A client without Reports answers exactly like one that does not exist.
  if (!client || !enabledFor(client.name)) return notFound();
  return { user, client, canManage: canManageClient(user, client) };
}

/** A signed-in member of staff and a client that has Reports. (Client logins are not staff: requireAuth refuses them.) */
export async function forClient(clientId: string): Promise<Ctx | NextResponse> {
  const { user, error } = await requireAuth();
  if (error) return error;
  return clientCtx(user, clientId);
}

/** The same, starting from a report: it is always looked up together with the client it belongs to. */
export async function forReport(reportId: string) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const report = /^[a-z0-9]{10,40}$/.test(reportId) ? await prisma.clientReport.findUnique({ where: { id: reportId } }) : null;
  if (!report) return notFound();
  const ctx = await clientCtx(user, report.clientId);
  return ctx instanceof NextResponse ? ctx : { ...ctx, report };
}

export async function forVersion(versionId: string) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const version = /^[a-z0-9]{10,40}$/.test(versionId) ? await prisma.clientReportVersion.findUnique({ where: { id: versionId } }) : null;
  const report = version ? await prisma.clientReport.findUnique({ where: { id: version.reportId } }) : null;
  if (!version || !report) return notFound();
  const ctx = await clientCtx(user, report.clientId);
  return ctx instanceof NextResponse ? ctx : { ...ctx, report, version };
}

export const log = (user: AuthenticatedUser, action: string, reportId: string, detail?: Record<string, unknown>) =>
  createAuditLog(user.viewingAs?.adminId ?? user.id, `CLIENT_REPORT_${action}`, reportId, 'ClientReport',
    detail ? Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, { before: null, after: v }])) : undefined);

// ── What the Reports tab and the connector see ───────────────────────────────

export async function listReports(ctx: Ctx) {
  const reports = await prisma.clientReport.findMany({ where: { clientId: ctx.client.id }, orderBy: { createdAt: 'desc' } });
  const ids = reports.map((r) => r.id);
  const [versions, files] = await Promise.all([
    prisma.clientReportVersion.findMany({ where: { reportId: { in: ids } }, orderBy: { number: 'desc' } }),
    prisma.clientReportFile.findMany({ where: { reportId: { in: ids } }, select: { versionId: true, name: true, kind: true, size: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(versions.flatMap((v) => [v.uploadedById, v.publishedById ?? '']))].filter(Boolean) } }, select: { id: true, name: true } });
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const now = new Date();
  return reports.map((r) => ({
    id: r.id, title: r.title, brand: r.brand, archived: r.status !== 'ACTIVE', createdAt: r.createdAt,
    publishedVersionId: r.currentVersionId,
    link: {
      state: linkState(r, now), passwordRequired: !!r.passwordHash, turnedOff: r.linkOff, expiresAt: r.expiresAt,
      lastOpenedAt: r.lastOpenedAt, timesOpened: r.openCount,
      // The address itself is only for the people who manage it. The password is never sent anywhere after it is made.
      ...(ctx.canManage ? { url: clientLink(decryptSecret(r.tokenEnc)) } : {}),
    },
    versions: versions.filter((v) => v.reportId === r.id).map((v) => ({
      id: v.id, number: v.number, dataUpTo: v.dataUpTo, uploadedBy: nameOf.get(v.uploadedById) ?? 'Someone', uploadedAt: v.createdAt,
      state: v.status === 'UPLOADING' ? 'UPLOADING' : v.id === r.currentVersionId ? 'PUBLISHED' : v.publishedAt ? 'OLDER' : 'DRAFT',
      publishedAt: v.publishedAt, publishedBy: v.publishedById ? nameOf.get(v.publishedById) ?? null : null,
      files: files.filter((f) => f.versionId === v.id).map((f) => ({ name: f.name, kind: f.kind, size: f.size })),
      ...(v.status === 'DRAFT' ? { previewUrl: previewAddress(v.id) } : {}),
    })),
  }));
}

export async function createReport(ctx: Ctx, title: string, brand: string | null) {
  const { token, hash } = newToken();
  // A password nobody has seen: the link asks for one from the first moment. A manager sets one to hand over.
  const bcrypt = (await import('bcryptjs')).default;
  const report = await prisma.clientReport.create({ data: {
    clientId: ctx.client.id, title, brand, tokenHash: hash, tokenEnc: encryptSecret(token),
    passwordHash: await bcrypt.hash(newToken().token, 12), createdById: ctx.user.id,
  } });
  await log(ctx.user, 'CREATED', report.id, { title, client: ctx.client.name });
  return report;
}

// ── Uploading ────────────────────────────────────────────────────────────────

/** A new draft version with one short-lived upload address per file. */
export async function startUpload(ctx: Ctx, report: { id: string; status: string }, files: PlannedFile[], dataUpTo: string | null) {
  const last = await prisma.clientReportVersion.findFirst({ where: { reportId: report.id }, orderBy: { number: 'desc' }, select: { number: true } });
  const version = await prisma.clientReportVersion.create({ data: { reportId: report.id, number: (last?.number ?? 0) + 1, dataUpTo, uploadedById: ctx.user.id } });
  const expires = new Date(Date.now() + UPLOAD_MINUTES * 60_000);
  const out: { name: string; size: number; uploadUrl: string; parts: number }[] = [];
  for (const f of files) {
    const { token, hash } = newToken();
    await prisma.clientReportFile.create({ data: { versionId: version.id, reportId: report.id, kind: f.kind, name: f.name, size: f.size, uploadTokenHash: hash, uploadExpiresAt: expires } });
    out.push({ name: f.name, size: f.size, uploadUrl: uploadAddress(token), parts: Math.ceil(f.size / PIECE_MAX) });
  }
  await log(ctx.user, 'UPLOAD_STARTED', report.id, { version: version.number, files: files.map((f) => f.name) });
  return { versionId: version.id, versionNumber: version.number, expiresAt: expires, maxBytesPerRequest: PIECE_MAX, files: out };
}

/** One piece arriving at an upload address. Nothing but the address is needed, and it only ever accepts that one file. */
export async function takePiece(token: string, part: number, body: Buffer): Promise<{ status: number; body: Record<string, unknown> }> {
  const file = await prisma.clientReportFile.findUnique({ where: { uploadTokenHash: hashToken(token) } });
  if (!file || file.status !== 'UPLOADING' || file.uploadExpiresAt.getTime() <= Date.now()) return { status: 404, body: { error: 'This upload address is not valid any more. Ask for a new one.' } };
  const parts = Math.ceil(file.size / PIECE_MAX);
  if (!Number.isInteger(part) || part < 1 || part > parts) return { status: 400, body: { error: `This file takes ${parts} part(s); part must be 1 to ${parts}.` } };
  const expected = part < parts ? PIECE_MAX : file.size - PIECE_MAX * (parts - 1);
  if (body.length !== expected) return { status: 400, body: { error: `Part ${part} of "${file.name}" should be ${expected} bytes, but ${body.length} arrived. Send the file exactly as it is, split every ${PIECE_MAX} bytes.` } };
  // Sending a part again replaces it.
  await prisma.clientReportPiece.deleteMany({ where: { fileId: file.id, n: part } });
  await prisma.clientReportPiece.create({ data: { fileId: file.id, n: part, data: body } });
  const have = await prisma.clientReportPiece.findMany({ where: { fileId: file.id }, select: { n: true } });
  const got = new Set(have.map((p) => p.n)).size;
  return { status: 200, body: { ok: true, file: file.name, partsReceived: got, partsExpected: parts } };
}

async function pieces(fileId: string): Promise<Buffer> {
  const rows = await prisma.clientReportPiece.findMany({ where: { fileId }, orderBy: { n: 'asc' } });
  const byN = new Map(rows.map((r) => [r.n, Buffer.from(r.data)]));
  return Buffer.concat([...byN.keys()].sort((a, b) => a - b).map((n) => byN.get(n)!));
}

/** Where a finished file is kept: the private Drive folder on the live site; the database on staging and on a developer's computer. */
async function storeNow(): Promise<'drive' | 'db' | null> {
  if (isStaging()) return 'db';
  if (await driveSetup()) return 'drive';
  return process.env.NODE_ENV !== 'production' && !process.env.VERCEL ? 'db' : null;
}

/** A folder nobody is given access to: "Client reports / <client>". Files leave it only through Desk, after its checks. */
async function reportsFolder(client: ClientRow): Promise<string> {
  const setup = await driveSetup();
  const root = setup?.mode === 'oauth' ? await ensureFolder('root', 'Backbone') : (setup?.folders.finance ?? setup?.folders.payslips ?? setup?.folders.backups);
  if (!root) throw new Error('Google Drive has no folder to put files in yet.');
  return ensureFolder(await ensureFolder(root, 'Client reports'), `${folderNameFor(client.name)} (${client.id.slice(-6)})`);
}

/** Checks every file arrived whole and is what its name says, then stores it. The version becomes a draft. */
export async function finishUpload(ctx: Ctx, report: { id: string }, version: { id: string; number: number; status: string }): Promise<{ error: string; status: number } | { ok: true }> {
  if (version.status !== 'UPLOADING') return { ok: true };
  const store = await storeNow();
  if (!store) return { error: 'File storage is not connected. An admin needs to press "Connect Google Drive" in Settings.', status: 503 };
  const files = await prisma.clientReportFile.findMany({ where: { versionId: version.id } });
  for (const f of files) {
    if (f.status === 'READY') continue;
    const buf = await pieces(f.id);
    if (buf.length !== f.size) return { error: `"${f.name}" has not fully arrived (${buf.length} of ${f.size} bytes). Upload it again, then finish.`, status: 409 };
    const good = f.kind === 'html' ? looksLikeHtml(buf) : looksLikeXlsx(buf);
    if (!good) return { error: `"${f.name}" is not a real ${f.kind === 'html' ? 'HTML page' : 'Excel workbook'}. Only .html and .xlsx files are accepted.`, status: 400 };
    let storeId: string | null = null;
    if (store === 'drive') {
      storeId = (await uploadFile({ name: `v${version.number} ${f.name}`, mimeType: mimeOf(f.kind as FileKind), body: buf, folderId: await reportsFolder(ctx.client) })).id;
      await prisma.clientReportPiece.deleteMany({ where: { fileId: f.id } });
    }
    // Marked ready one by one, so finishing again after a hiccup never stores the same file twice.
    await prisma.clientReportFile.update({ where: { id: f.id }, data: { status: 'READY', storeKind: store, storeId } });
  }
  await prisma.clientReportVersion.update({ where: { id: version.id }, data: { status: 'DRAFT' } });
  await log(ctx.user, 'UPLOADED', report.id, { version: version.number, files: files.map((f) => `${f.name} (${f.size} bytes)`), storedIn: store });
  return { ok: true };
}

/** A stored file's bytes. Callers have already checked the reader may have this exact file. */
export async function readFile(f: { id: string; storeKind: string | null; storeId: string | null }): Promise<Buffer> {
  if (f.storeKind === 'drive' && f.storeId) return downloadFile(f.storeId);
  if (f.storeKind === 'db') return pieces(f.id);
  throw new Error('This file is not stored yet.');
}

/** A file of one version by the name the dashboard links it with ("index.html" is the dashboard itself). */
export async function fileOfVersion(versionId: string, name: string) {
  const files = await prisma.clientReportFile.findMany({ where: { versionId, status: 'READY' } });
  if (name.toLowerCase() === 'index.html') return files.find((f) => f.kind === 'html') ?? null;
  return files.find((f) => f.kind === 'xlsx' && f.name === name) ?? files.find((f) => f.kind === 'xlsx' && f.name.toLowerCase() === name.toLowerCase()) ?? null;
}

/** The report a dashboard page may talk to Desk about (its costs, Beebi), from the signed stamp in its address; or null. */
export async function reportForView(token: string, raw: string) {
  const pass = readView(raw, reportSecret());
  if (!pass || pass.preview !== (token === 'preview')) return null;
  // a page left open: its stamp has run out for the files, but may still save for a while
  if (Date.now() > pass.until + COSTS_GRACE_HOURS * 3600_000) return null;
  const version = await prisma.clientReportVersion.findUnique({ where: { id: pass.versionId }, select: { reportId: true, status: true } });
  const report = version ? await prisma.clientReport.findUnique({ where: { id: version.reportId } }) : null;
  if (!version || !report || version.status !== 'DRAFT' || report.status !== 'ACTIVE') return null;
  if (!pass.preview && (hashToken(token) !== report.tokenHash || linkState(report) !== 'LIVE')) return null;
  return report;
}

