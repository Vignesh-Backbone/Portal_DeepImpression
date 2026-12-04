import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  role: z.string().trim().max(80).nullable().optional().transform((v) => v || null),
  email: z.string().trim().max(200).nullable().optional().refine((v) => !v || /^\S+@\S+\.\S+$/.test(v), 'That email does not look right.').transform((v) => v || null),
  phone: z.string().trim().max(30).nullable().optional().transform((v) => v || null),
  notes: z.string().trim().max(500).nullable().optional().transform((v) => v || null),
});

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; contactId: string }> }) {
  const { id, contactId } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const done = await prisma.clientContact.updateMany({ where: { id: contactId, clientId: id }, data: parsed.data });
  if (done.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ data: await prisma.clientContact.findUnique({ where: { id: contactId } }) });
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string; contactId: string }> }) {
  const { id, contactId } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  await prisma.clientContact.deleteMany({ where: { id: contactId, clientId: id } });
  return NextResponse.json({ data: { ok: true } });
}
