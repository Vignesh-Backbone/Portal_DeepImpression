import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { sendClientInvite } from '@/lib/clientPortal/invite';

const adminOnly = () => NextResponse.json({ error: 'Only an admin can manage client logins.' }, { status: 403 });

/** The people at this client who can sign in to the client portal. Admins only. */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return adminOnly();
  const rows = await prisma.clientUser.findMany({ where: { clientId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, email: true, isActive: true, invitedAt: true, lastLoginAt: true, passwordHash: true } });
  return NextResponse.json({ data: rows.map(({ passwordHash, ...r }) => ({ ...r, hasPassword: !!passwordHash })) });
}

const body = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email().max(200), sendInvite: z.boolean().optional() });

/** Adds a client login. It has no password: the person chooses one through the emailed link (sent now, or later with "Send invite"). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return adminOnly();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Enter a name and a valid email address.' }, { status: 400 });
  const { name, email } = parsed.data;
  const client = await prisma.client.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  const [staff, taken] = await Promise.all([
    prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }),
    prisma.clientUser.findUnique({ where: { email }, select: { id: true } }),
  ]);
  if (staff) return NextResponse.json({ error: 'This email already belongs to a staff account, so it cannot be a client login.' }, { status: 409 });
  if (taken) return NextResponse.json({ error: 'This email already has a client login.' }, { status: 409 });

  const created = await prisma.clientUser.create({ data: { name, email, clientId: client.id, createdById: user.id } });
  await createAuditLog(user.id, 'CLIENT_LOGIN_CREATED', client.id, 'Client', { email: { before: null, after: email } });
  let invited = false, inviteError: string | null = null;
  if (parsed.data.sendInvite) {
    try { await sendClientInvite(created.id, req); invited = true; } catch (e) { inviteError = (e as Error).message; }
  }
  return NextResponse.json({ data: { id: created.id, invited, inviteError } }, { status: 201 });
}
