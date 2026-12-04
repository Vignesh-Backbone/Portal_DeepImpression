import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { asItems, defaultItems, newItemId, patchSchema, progress } from '@/lib/joinerChecklist';

type Params = { params: Promise<{ id: string }> };

/** GET — the person's new-joiner checklist (made with the standard steps the first time). Admins, or the person. */
export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN' && user.id !== id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const row = await prisma.joinerChecklist.upsert({ where: { userId: id }, update: {}, create: { userId: id, items: defaultItems() as object[] } });
  const items = asItems(row.items);
  return NextResponse.json({ data: { items, ...progress(items), canManage: user.role === 'ADMIN' } });
}

/**
 * PATCH — tick/untick a step, add one, or remove one.
 * Admins can do anything; the person can only tick or untick their own steps.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const isAdmin = user.role === 'ADMIN';
  if (!isAdmin && user.id !== id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid change' }, { status: 400 });
  const body = parsed.data;
  if (body.op !== 'toggle' && !isAdmin) return NextResponse.json({ error: 'Only an admin can change the steps.' }, { status: 403 });

  const row = await prisma.joinerChecklist.upsert({ where: { userId: id }, update: {}, create: { userId: id, items: defaultItems() as object[] } });
  let items = asItems(row.items);
  if (body.op === 'toggle') {
    if (!items.some((i) => i.id === body.itemId)) return NextResponse.json({ error: 'Step not found' }, { status: 404 });
    items = items.map((i) => (i.id === body.itemId ? { ...i, done: body.done, doneAt: body.done ? new Date().toISOString() : null, doneBy: body.done ? user.name ?? null : null } : i));
  } else if (body.op === 'add') {
    items = [...items, { id: newItemId(), section: body.section, label: body.label, done: false, doneAt: null, doneBy: null }];
  } else {
    items = items.filter((i) => i.id !== body.itemId);
  }
  await prisma.joinerChecklist.update({ where: { userId: id }, data: { items: items as object[] } });
  return NextResponse.json({ data: { items, ...progress(items), canManage: isAdmin } });
}
