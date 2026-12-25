import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { copyClientInvite, sendClientInvite } from '@/lib/clientPortal/invite';
import { clientNames } from '@/lib/commandCentreScope';
import { regionsOf } from '@/lib/clientPortal/dashboards';
import { mayManageClientLogins } from '@/lib/clientPortal/manage';

const body = z.object({ isActive: z.boolean().optional(), sendInvite: z.literal(true).optional(), copyInvite: z.literal(true).optional(), regions: z.array(z.string().trim().min(1).max(40)).max(10).optional() });

/** Switch a client login off or on, email its "choose your password" link again, or get that invite as text to paste. Admins, Arun and the brand's KAM. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; userId: string }> }) {
  const { id, userId } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await mayManageClientLogins(user, id))) return NextResponse.json({ error: 'Only an admin or this brand\'s KAM can manage its logins.' }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  const row = await prisma.clientUser.findFirst({ where: { id: userId, clientId: id }, select: { id: true, email: true, isActive: true, regions: true, invitedAt: true, passwordHash: true } });
  if (!row) return NextResponse.json({ error: 'Client login not found' }, { status: 404 });

  if (parsed.data.regions) {
    const c = await prisma.client.findUnique({ where: { id }, select: { name: true, brands: true } });
    const countries = c ? regionsOf(clientNames(c)) : [];
    const regions = [...new Set(parsed.data.regions)];
    if (!regions.length || regions.some((r) => !countries.includes(r))) return NextResponse.json({ error: `Choose at least one of ${countries.join(' and ')}.` }, { status: 400 });
    const limit = regions.length < countries.length ? regions : [];
    await prisma.clientUser.update({ where: { id: row.id }, data: { regions: limit } });
    await createAuditLog(user.id, 'CLIENT_LOGIN_COUNTRIES', id, 'Client', { [row.email]: { before: row.regions.join(', ') || 'all', after: limit.join(', ') || 'all' } });
  }
  if (typeof parsed.data.isActive === 'boolean') {
    await prisma.clientUser.update({ where: { id: row.id }, data: { isActive: parsed.data.isActive } });
    await createAuditLog(user.id, parsed.data.isActive ? 'CLIENT_LOGIN_ENABLED' : 'CLIENT_LOGIN_DISABLED', id, 'Client', { email: { before: null, after: row.email } });
  }
  if (parsed.data.sendInvite) {
    if (parsed.data.isActive === false || (!row.isActive && parsed.data.isActive !== true)) return NextResponse.json({ error: 'Switch this login on before sending an invite.' }, { status: 400 });
    try { await sendClientInvite(row.id, req); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
    await createAuditLog(user.id, 'CLIENT_LOGIN_INVITED', id, 'Client', { email: { before: null, after: row.email } });
  }
  if (parsed.data.copyInvite) {
    if (parsed.data.isActive === false || (!row.isActive && parsed.data.isActive !== true)) return NextResponse.json({ error: 'Switch this login on before sharing an invite.' }, { status: 400 });
    if (!row.invitedAt && !parsed.data.sendInvite) return NextResponse.json({ error: 'Send the invite first, then copy the link.' }, { status: 400 });
    if (row.passwordHash) return NextResponse.json({ error: 'This person has already chosen a password. If they forgot it, they can use "Forgot password" on the sign-in page.' }, { status: 400 });
    const message = await copyClientInvite(row.id, req);
    await createAuditLog(user.id, 'CLIENT_LOGIN_INVITE_COPIED', id, 'Client', { email: { before: null, after: row.email } });
    return NextResponse.json({ data: { ok: true, message } });
  }
  return NextResponse.json({ data: { ok: true } });
}
