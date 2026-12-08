import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';
import { workSchema } from '@/lib/clientWork';

/**
 * PATCH - { action: 'approve' | 'reject' | 'remove', note? } or the entry's details again to correct it.
 * Approving and rejecting are for the account lead or an admin. The person who wrote an entry may correct or remove it
 * until it is approved; after that only the account lead or an admin may. A corrected entry goes back for approval
 * unless the approver made the change. Removing keeps the row (status REMOVED).
 */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  const entry = await prisma.clientWork.findFirst({ where: { id: entryId, clientId: id, status: { not: 'REMOVED' } } });
  if (!entry) return NextResponse.json({ error: 'Entry not found' }, { status: 404 });
  const approver = canManageClient(user, client), mine = entry.createdById === user.id && entry.status !== 'APPROVED';
  const body = (await req.json().catch(() => null)) as { action?: unknown; note?: unknown } | null;
  const review = { reviewedById: user.id, reviewedByName: user.name, reviewedAt: new Date() };

  if (body?.action === 'approve' || body?.action === 'reject') {
    if (!approver) return forbidden();
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
    if (body.action === 'reject' && note.length < 3) return NextResponse.json({ error: 'Say what needs to change.' }, { status: 400 });
    return NextResponse.json({ data: await prisma.clientWork.update({ where: { id: entryId }, data: { status: body.action === 'approve' ? 'APPROVED' : 'REJECTED', reviewNote: note || null, ...review } }) });
  }
  if (body?.action === 'remove') {
    if (!approver && !mine) return forbidden();
    return NextResponse.json({ data: await prisma.clientWork.update({ where: { id: entryId }, data: { status: 'REMOVED', ...review } }) });
  }
  if (!approver && !mine) return forbidden();
  const parsed = workSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  const v = parsed.data;
  return NextResponse.json({ data: await prisma.clientWork.update({ where: { id: entryId }, data: {
    date: v.date, title: v.title, team: v.team, job: v.job, count: v.count, minutes: v.minutes ?? null, kind: v.kind,
    amount: v.kind === 'KEPT_RUNNING' ? null : v.amount ?? null, currency: v.currency, how: v.how || null, proofUrl: v.proofUrl || null,
    ...(approver ? { status: 'APPROVED', reviewNote: null, ...review } : { status: 'PENDING', reviewNote: null }),
  } }) });
}
