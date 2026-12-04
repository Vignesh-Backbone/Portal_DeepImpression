import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { templateSchema } from '@/lib/taskTemplates';

/** GET — every task template. */
export async function GET() {
  const { error } = await requireAuth();
  if (error) return error;
  const rows = await prisma.taskTemplate.findMany({ where: { deletedAt: { isSet: false } }, orderBy: { name: 'asc' } });
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById))] } }, select: { id: true, name: true } });
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  return NextResponse.json({ data: rows.map((r) => ({ ...r, createdBy: nameOf.get(r.createdById) ?? null })) });
}

/** POST — save a new template. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = templateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid template' }, { status: 400 });
  const row = await prisma.taskTemplate.create({
    data: { name: parsed.data.name, description: parsed.data.description ?? null, items: parsed.data.items, createdById: user.id },
  });
  return NextResponse.json({ data: row }, { status: 201 });
}
