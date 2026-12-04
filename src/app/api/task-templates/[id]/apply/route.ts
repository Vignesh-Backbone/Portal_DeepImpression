import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { applySchema, applyTemplate, templateItemSchema } from '@/lib/taskTemplates';

/** POST — create every task in the template for a client. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;

  const t = await prisma.taskTemplate.findUnique({ where: { id } });
  if (!t || t.deletedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = applySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });

  const items = templateItemSchema.array().safeParse(t.items);
  if (!items.success || !items.data.length) return NextResponse.json({ error: 'This template has no valid tasks. Edit it first.' }, { status: 400 });

  try {
    const made = await applyTemplate(items.data, parsed.data, user.id, t.name);
    return NextResponse.json({ data: { created: made.length, tasks: made } }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
