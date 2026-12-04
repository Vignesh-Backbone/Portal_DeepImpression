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

/** GET - the other people at this client (the main contact lives on the client itself). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { error } = await loadClient(id);
  if (error) return error;
  return NextResponse.json({ data: await prisma.clientContact.findMany({ where: { clientId: id }, orderBy: { createdAt: 'asc' } }) });
}

/** POST - add a person (admin or the account lead). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  if ((await prisma.clientContact.count({ where: { clientId: id } })) >= 30) return NextResponse.json({ error: 'That is plenty of contacts for one client.' }, { status: 400 });
  return NextResponse.json({ data: await prisma.clientContact.create({ data: { clientId: id, ...parsed.data } }) }, { status: 201 });
}
