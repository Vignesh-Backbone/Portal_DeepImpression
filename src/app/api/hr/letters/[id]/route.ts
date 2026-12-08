import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireHr } from '@/lib/hrLetters/access';
import { letterDataSchema } from '@/lib/hrLetters/types';

const SELECT = {
  id: true, kind: true, personName: true, personEmail: true, userId: true, status: true, data: true, sentAt: true, sentTo: true, sentByName: true,
  createdByName: true, updatedByName: true, createdAt: true, updatedAt: true,
} as const;
type Ctx = { params: Promise<{ id: string }> };
const SENT_LOCK = 'This letter was already emailed, so it is kept as it was sent. Make a new letter instead.';

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireHr();
  if (error) return error;
  const { id } = await ctx.params;
  const data = await prisma.hrLetter.findUnique({ where: { id }, select: SELECT });
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ data });
}

/** Save changes, or move between Draft and Issued. A letter that was emailed is never changed. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { user, error } = await requireHr();
  if (error) return error;
  const { id } = await ctx.params;
  const cur = await prisma.hrLetter.findUnique({ where: { id }, select: { status: true, kind: true } });
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (cur.status === 'SENT') return NextResponse.json({ error: SENT_LOCK }, { status: 409 });
  const body = await req.json().catch(() => null) ?? {};
  const update: Record<string, unknown> = { updatedByName: user.name };
  if (body.data !== undefined) {
    const parsed = letterDataSchema.safeParse(body.data);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form.', issues: parsed.error.issues }, { status: 400 });
    if (parsed.data.kind !== cur.kind) return NextResponse.json({ error: 'The kind of letter cannot be changed. Make a new letter.' }, { status: 400 });
    Object.assign(update, { data: parsed.data, personName: parsed.data.name, personEmail: parsed.data.email || null });
  }
  if (body.userId !== undefined) {
    const userId = typeof body.userId === 'string' && body.userId ? body.userId : null;
    if (userId && !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) return NextResponse.json({ error: 'That employee was not found.' }, { status: 400 });
    update.userId = userId;
  }
  if (body.status !== undefined) {
    if (body.status !== 'DRAFT' && body.status !== 'ISSUED') return NextResponse.json({ error: 'Unknown status' }, { status: 400 });
    update.status = body.status;
  }
  const data = await prisma.hrLetter.update({ where: { id }, data: update, select: SELECT });
  return NextResponse.json({ data });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireHr();
  if (error) return error;
  const { id } = await ctx.params;
  const cur = await prisma.hrLetter.findUnique({ where: { id }, select: { status: true } });
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (cur.status === 'SENT') return NextResponse.json({ error: 'A letter that was emailed is kept as a record and cannot be deleted.' }, { status: 409 });
  await prisma.hrLetter.delete({ where: { id } });
  return NextResponse.json({ data: { deleted: true } });
}
