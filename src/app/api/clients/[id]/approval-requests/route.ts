import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { loadClient } from '@/lib/clientAccess';
import { newToken } from '@/lib/approvalLinks';
import { siteUrl } from '@/lib/env';
import { safeFileName } from '@/lib/fileSafety';
import { uploadFile, DriveError } from '@/lib/google/drive';
import { createAuditLog } from '@/lib/audit';
import { sendEmail } from '@/lib/mailer';
import { requestLinkEmail } from '@/lib/emails/approvalRequest';
import { MAX_FILES, MAX_TOTAL_BYTES, REQUEST_DAYS_DEFAULT, approvalRequestUrl, attachmentType, isEmail, normPhone, type AttachedFile } from '@/lib/approvalRequests';
import { approvalsFolder, publicView } from '@/lib/approvalRequestsServer';

export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/** GET — this client's approval requests, newest first. Every employee may see and send them. */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;

  const rows = await prisma.approvalRequest.findMany({ where: { clientId: id }, orderBy: { createdAt: 'desc' }, take: 100 });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, name: true } });
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  return NextResponse.json({ data: rows.map((r) => publicView(r, nameOf.get(r.createdById) ?? null)) });
}

const fields = z.object({
  title:       z.string().trim().min(3, 'Give it a short title').max(140),
  details:     z.string().trim().min(3, 'Say what needs approval').max(5000),
  sentToName:  z.string().trim().max(120).optional(),
  sentToEmail: z.string().trim().max(200).optional().refine((v) => !v || isEmail(v), 'That email does not look right'),
  sentToPhone: z.string().trim().max(30).optional(),
  days:        z.coerce.number().int().min(1).max(60).optional(),
  emailLink:   z.enum(['0', '1']).optional(),
  kind:        z.enum(['EVENT_PLAN', 'MONTHLY_PLAN', 'STOCK_PO']).optional(),
  ref:         z.string().trim().max(120).optional(),
});

/**
 * POST (multipart) — a new request with its workings. Files go to the client's Drive "Approvals" folder.
 * The link is returned once, here, and never again (only its hash is kept).
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Send the request as a form.' }, { status: 400 });
  const str = (k: string) => { const v = form.get(k); return typeof v === 'string' && v.trim() ? v : undefined; };
  const parsed = fields.safeParse({ title: str('title'), details: str('details'), sentToName: str('sentToName'), sentToEmail: str('sentToEmail'), sentToPhone: str('sentToPhone'), days: str('days'), emailLink: str('emailLink'), kind: str('kind'), ref: str('ref') });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const d = parsed.data;
  const phone = d.sentToPhone ? normPhone(d.sentToPhone) : null;
  if (d.sentToPhone && !phone) return NextResponse.json({ error: 'That WhatsApp number does not look right.' }, { status: 400 });

  const uploads = form.getAll('files').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f && (f as File).size > 0);
  if (uploads.length > MAX_FILES) return NextResponse.json({ error: `Attach at most ${MAX_FILES} files.` }, { status: 400 });
  if (uploads.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) return NextResponse.json({ error: 'The files are too big together (4 MB at most). Share large files as a PDF or split them.' }, { status: 413 });

  const prepared: { name: string; mime: string; body: Buffer }[] = [];
  for (const f of uploads) {
    const body = Buffer.from(await f.arrayBuffer());
    const mime = attachmentType(f.name, body);
    if (!mime) return NextResponse.json({ error: `"${f.name}" can't be attached. Use PDF, Excel, CSV, Word, PowerPoint or an image.` }, { status: 400 });
    prepared.push({ name: safeFileName(f.name, 'workings'), mime, body });
  }

  const files: AttachedFile[] = [];
  if (prepared.length) {
    try {
      const folder = await approvalsFolder(client);
      const stamp = new Date().toISOString().slice(0, 10);
      for (const f of prepared) {
        const up = await uploadFile({ name: `${stamp} ${d.title.slice(0, 50)} - ${f.name}`, mimeType: f.mime, body: f.body, folderId: folder });
        files.push({ driveId: up.id, name: f.name, mime: f.mime, size: f.body.length });
      }
    } catch (e) {
      const msg = e instanceof DriveError ? e.message : 'Could not save the files to Google Drive.';
      return NextResponse.json({ error: msg }, { status: 502 });
    }
  }

  const { token, hash } = newToken();
  const days = d.days ?? REQUEST_DAYS_DEFAULT;
  const created = await prisma.approvalRequest.create({
    data: {
      clientId: id, createdById: user.id, title: d.title, details: d.details, files: files as unknown as object[], tokenHash: hash,
      sentToName: d.sentToName ?? null, sentToEmail: d.sentToEmail?.toLowerCase() ?? null, sentToPhone: phone, kind: d.kind ?? null, ref: d.ref ?? null,
      expiresAt: new Date(Date.now() + days * 86_400_000),
      revokedAt: null, decision: null, decidedAt: null, otpHash: null, otpEmail: null, otpExpiresAt: null,
    },
  });
  await createAuditLog(user.id, 'APPROVAL_REQUEST_CREATED', created.id, 'ApprovalRequest', { title: { before: null, after: d.title }, client: { before: null, after: client.name } });

  const url = approvalRequestUrl(siteUrl(), token);
  let emailed = false;
  if (d.emailLink === '1' && d.sentToEmail) {
    const m = requestLinkEmail({ toName: d.sentToName ?? null, fromName: user.name, clientName: client.name, title: d.title, link: url, expires: created.expiresAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) });
    try { await sendEmail({ to: d.sentToEmail, subject: m.subject, html: m.html }); emailed = true; }
    catch (e) { console.error('[approval-request] link email failed', (e as Error).message); }
  }

  return NextResponse.json({ data: { ...publicView(created, user.name), url, emailed } }, { status: 201 });
}
