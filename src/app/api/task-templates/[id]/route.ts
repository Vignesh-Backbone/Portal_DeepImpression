import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { templateSchema } from '@/lib/taskTemplates';

type Params = { params: Promise<{ id: string }> };

async function editable(id: string, userId: string, isAdmin: boolean) {
  const t = await prisma.taskTemplate.findUnique({ where: { id } });
  if (!t || t.deletedAt) return { status: 404 as const };
  if (!isAdmin && t.createdById !== userId) return { status: 403 as const };
  return { t };
}

/** PUT — change a template (whoever made it, or an admin). */
export async function PUT(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const e = await editable(id, user.id, user.role === 'ADMIN');
  if (!('t' in e)) return NextResponse.json({ error: e.status === 404 ? 'Not found' : 'Only the person who made it, or an admin, can change it.' }, { status: e.status });
  const parsed = templateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid template' }, { status: 400 });
  const row = await prisma.taskTemplate.update({ where: { id }, data: { name: parsed.data.name, description: parsed.data.description ?? null, items: parsed.data.items } });
  return NextResponse.json({ data: row });
}

/** DELETE — remove a template (kept in the database, hidden). Tasks made from it are not touched. */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const e = await editable(id, user.id, user.role === 'ADMIN');
  if (!('t' in e)) return NextResponse.json({ error: e.status === 404 ? 'Not found' : 'Only the person who made it, or an admin, can delete it.' }, { status: e.status });
  await prisma.taskTemplate.update({ where: { id }, data: { deletedAt: new Date() } });
  return NextResponse.json({ data: { ok: true } });
}
