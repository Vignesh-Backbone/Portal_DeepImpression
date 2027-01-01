import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { sendClientInvite } from '@/lib/clientPortal/invite';
import { clientNames } from '@/lib/commandCentreScope';
import { regionsOf } from '@/lib/clientPortal/dashboards';
import { mayManageClientLogins } from '@/lib/clientPortal/manage';
import { loginOwner } from '@/lib/clientPortal/owner';

/** The countries this client's dashboards cover: the only values a login can be limited to. */
async function countriesOf(id: string) {
  const c = await prisma.client.findUnique({ where: { id }, select: { name: true, brands: true } });
  return c ? regionsOf(clientNames(c)) : [];
}

const adminOnly = () => NextResponse.json({ error: 'Only an admin or this brand\'s KAM can manage its logins.' }, { status: 403 });

/** The people at this client who can sign in to the client portal. Admins, Arun and the brand's KAM. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await mayManageClientLogins(user, id))) return adminOnly();
  const rows = await prisma.clientUser.findMany({ where: { clientId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, isActive: true, invitedAt: true, lastLoginAt: true, passwordHash: true, regions: true } });
  return NextResponse.json({ data: rows.map(({ passwordHash, ...r }) => ({ ...r, hasPassword: !!passwordHash })), countries: await countriesOf(id) });
}

const body = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200), sendInvite: z.boolean().optional(), regions: z.array(z.string().trim().min(1).max(40)).max(10).optional() });

/** Adds a client login. It has no password: the person chooses one through the emailed link (sent now, or later with "Send invite"). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!(await mayManageClientLogins(user, id))) return adminOnly();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Enter a name and a valid email address.' }, { status: 400 });
  const { name, email } = parsed.data;
  const client = await loginOwner(id); // a client, or a private brand whose logins are kept under "brand:<slug>"
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  const [staff, taken] = await Promise.all([
    prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
    prisma.clientUser.findUnique({ where: { email }, select: { id: true } }),
  ]);
  if (staff) return NextResponse.json({ error: 'This email already belongs to a staff account, so it cannot be a client login.' }, { status: 409 });
  if (taken) return NextResponse.json({ error: 'This email already has a client login.' }, { status: 409 });

  const countries = await countriesOf(client.id);
  const regions = [...new Set(parsed.data.regions ?? [])];
  if (regions.some((r) => !countries.includes(r))) return NextResponse.json({ error: `This client's dashboards cover ${countries.join(' and ') || 'no countries'}.` }, { status: 400 });
  // every country ticked is the same as no limit
  const limit = regions.length && regions.length < countries.length ? regions : [];
  const created = await prisma.clientUser.create({ data: { name, email, clientId: client.id, createdById: user.id, regions: limit } });
  await createAuditLog(user.id, 'CLIENT_LOGIN_CREATED', client.id, 'Client', { email: { before: null, after: email }, ...(limit.length ? { countries: { before: null, after: limit.join(', ') } } : {}) });
  let invited = false, inviteError: string | null = null;
  if (parsed.data.sendInvite) {
    try { await sendClientInvite(created.id, req); invited = true; } catch (e) { inviteError = (e as Error).message; }
  }
  return NextResponse.json({ data: { id: created.id, invited, inviteError } }, { status: 201 });
}
