import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAgreements } from '@/lib/agreements/access';
import { agreementDataSchema, STATUSES } from '@/lib/agreements/types';
import { buildAgreement, leftovers } from '@/lib/agreements/text';

const SELECT = {
  id: true, clientName: true, country: true, status: true, version: true, data: true, notes: true, signedFileName: true, signedAt: true,
  createdByName: true, updatedByName: true, createdAt: true, updatedAt: true,
} as const;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const data = await prisma.agreement.findUnique({ where: { id }, select: SELECT });
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ data });
}

/** Save changes. Editing an agreement that was already sent makes it the next version (" - v2"). */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { user, error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const cur = await prisma.agreement.findUnique({ where: { id }, select: { status: true, version: true, data: true } });
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = await req.json().catch(() => null) ?? {};
  const update: Record<string, unknown> = { updatedByName: user.name };

  if (body.data !== undefined) {
    const parsed = agreementDataSchema.safeParse(body.data);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form.', issues: parsed.error.issues }, { status: 400 });
    const left = leftovers(buildAgreement(parsed.data));
    if (left.length) return NextResponse.json({ error: `The agreement still contains: ${left.join(', ')}. Fix those fields.` }, { status: 400 });
    const changed = JSON.stringify(parsed.data) !== JSON.stringify(cur.data);
    if (changed && cur.status === 'SIGNED') return NextResponse.json({ error: 'This agreement is signed. Fee changes after signing go in a separate dated Annexure, so make a new agreement for that instead.' }, { status: 409 });
    if (changed) {
      update.data = parsed.data;
      update.clientName = parsed.data.client.brand || parsed.data.client.legalName;
      update.country = parsed.data.country;
      if (cur.status === 'SENT') update.version = cur.version + 1;
    }
  }
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: 'Unknown status' }, { status: 400 });
    update.status = body.status;
  }
  if (typeof body.notes === 'string') update.notes = body.notes.slice(0, 2000);
  const data = await prisma.agreement.update({ where: { id }, data: update, select: SELECT });
  return NextResponse.json({ data });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const cur = await prisma.agreement.findUnique({ where: { id }, select: { status: true } });
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (cur.status === 'SIGNED') return NextResponse.json({ error: 'A signed agreement cannot be deleted. Mark it as Ended instead.' }, { status: 409 });
  await prisma.agreement.delete({ where: { id } });
  return NextResponse.json({ data: { deleted: true } });
}
