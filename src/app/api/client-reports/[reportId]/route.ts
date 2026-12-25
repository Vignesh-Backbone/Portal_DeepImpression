import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { clientLink, forReport, log, managersOnly } from '@/lib/clientReports/server';
import { newPassword, newToken } from '@/lib/clientReports/rules';
import { encryptSecret } from '@/lib/vault/crypto';

/**
 * PATCH - manage a report and its link. Only an admin or the client's account lead. Any of:
 *   { title, brand }                 rename
 *   { archived: true|false }         archive or bring back (an archived report's link shows nothing)
 *   { linkOff: true|false }          turn the link off or on
 *   { expiresAt: "2027-01-31"|null } when the link stops working
 *   { newLink: true }                a new address; the old one stops working at once
 *   { newPassword: true }            a new password, shown in this answer only
 *   { passwordRequired: false }      open without a password
 */
export async function PATCH(req: NextRequest, props: { params: Promise<{ reportId: string }> }) {
  const { reportId } = await props.params;
  const ctx = await forReport(reportId);
  if (ctx instanceof NextResponse) return ctx;
  if (!ctx.canManage) return managersOnly();
  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });

  const data: Record<string, unknown> = {};
  const done: Record<string, unknown> = {};
  const extra: { url?: string; password?: string } = {};

  if (typeof b.title === 'string') { const t = b.title.trim().slice(0, 120); if (!t) return NextResponse.json({ error: 'The title cannot be empty.' }, { status: 400 }); data.title = t; done.title = t; }
  if (typeof b.brand === 'string') { data.brand = b.brand.trim().slice(0, 120) || null; done.brand = data.brand; }
  if (typeof b.archived === 'boolean') { data.status = b.archived ? 'ARCHIVED' : 'ACTIVE'; done.archived = b.archived; }
  if (typeof b.linkOff === 'boolean') { data.linkOff = b.linkOff; done.linkTurnedOff = b.linkOff; }
  if (b.expiresAt === null) { data.expiresAt = null; done.expiry = 'none'; }
  else if (typeof b.expiresAt === 'string') {
    // A plain date means "until the end of that day in India".
    const d = /^\d{4}-\d{2}-\d{2}$/.test(b.expiresAt) ? new Date(`${b.expiresAt}T23:59:59+05:30`) : new Date(b.expiresAt);
    if (Number.isNaN(d.getTime())) return NextResponse.json({ error: 'That expiry date is not a date.' }, { status: 400 });
    data.expiresAt = d; done.expiry = d.toISOString();
  }
  if (b.newLink === true) {
    const { token, hash } = newToken();
    data.tokenHash = hash; data.tokenEnc = encryptSecret(token); data.openCount = 0; data.lastOpenedAt = null;
    extra.url = clientLink(token); done.newLink = true;
  }
  if (b.newPassword === true) {
    extra.password = newPassword();
    data.passwordHash = await bcrypt.hash(extra.password, 12); done.newPassword = true;
  } else if (b.passwordRequired === false) { data.passwordHash = null; done.passwordRemoved = true; }

  if (Object.keys(data).length === 0) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  await prisma.clientReport.update({ where: { id: ctx.report.id }, data });
  await log(ctx.user, 'CHANGED', ctx.report.id, done);
  return NextResponse.json({ ok: true, ...extra, ...(extra.password ? { note: 'Copy the password now: it is not shown again.' } : {}) });
}
