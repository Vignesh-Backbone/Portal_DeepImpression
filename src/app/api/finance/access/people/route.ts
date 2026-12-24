import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import { cleanModules, isFinanceOwner, MODULE_LABEL, otherModules } from '@/lib/finance/scope';

const callerIsOwner = async (id: string) => isFinanceOwner((await prisma.user.findUnique({ where: { id }, select: { email: true } }))?.email);

/** Admin: everyone who has been given Sales Funnel (admins always have it) or Finance (only the owner gives that, to anyone). */
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const users = await prisma.user.findMany({
    where: { isActive: true, deletedAt: { isSet: false } },
    select: { id: true, name: true, email: true, designation: true, role: true, moduleAccess: true },
    orderBy: { name: 'asc' },
  });
  return NextResponse.json({
    data: users
      .map((u) => ({ id: u.id, name: u.name, email: u.email, designation: u.designation, modules: cleanModules(u.moduleAccess).filter((m) => m === 'finance' || u.role !== 'ADMIN') }))
      .filter((u) => u.modules.length > 0),
  });
}

const addBody = z.object({
  email:   z.string().trim().email().max(200),
  modules: z.array(z.enum(['sales', 'finance'])).min(1, 'Choose a section'),
});

/** Admin: give a person access by email. They then see only their own records; admins see everything. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = addBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Enter an email and choose a section.' }, { status: 400 });

  const target = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() }, select: { id: true, name: true, role: true, isActive: true, moduleAccess: true } });
  if (!target || !target.isActive) return NextResponse.json({ error: 'There is no active employee with that email.' }, { status: 404 });
  const wantsFinance = parsed.data.modules.includes('finance');
  if (wantsFinance && !(await callerIsOwner(user.id))) return NextResponse.json({ error: 'Only the owner can give access to Finance.' }, { status: 403 });
  if (target.role === 'ADMIN' && !wantsFinance) return NextResponse.json({ error: `${target.name} is an admin and already has Sales Funnel.` }, { status: 400 });

  const before = cleanModules(target.moduleAccess);
  const next = cleanModules([...before, ...parsed.data.modules]);
  await prisma.user.update({ where: { id: target.id }, data: { moduleAccess: [...otherModules(target.moduleAccess), ...next] } });
  await createAuditLog(user.id, 'FINANCE_ACCESS_GRANTED', target.id, 'Employee', { Access: { before: before.join(', ') || 'none', after: next.join(', ') } });

  const added = next.filter((m) => !before.includes(m));
  if (added.length) {
    await createNotification(target.id, 'SYSTEM', 'You now have access to more of the portal', `${added.map((m) => MODULE_LABEL[m]).join(' and ')} ${added.length > 1 ? 'are' : 'is'} now in your sidebar.`, added[0] === 'sales' ? '/sales' : '/finance');
  }
  return NextResponse.json({ data: { id: target.id, name: target.name, modules: next } });
}

const removeBody = z.object({ userId: z.string().min(1).max(40), module: z.enum(['sales', 'finance']).optional() });

/** Admin: take access away (one section, or both). Their records stay and remain visible to admins. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = removeBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose who to remove.' }, { status: 400 });

  const target = await prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, moduleAccess: true } });
  if (!target) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const before = cleanModules(target.moduleAccess);
  const owner = await callerIsOwner(user.id);
  if (parsed.data.module === 'finance' && !owner) return NextResponse.json({ error: 'Only the owner can change who has Finance.' }, { status: 403 });
  // "Remove all" by an admin who is not the owner leaves Finance in place
  const next = parsed.data.module ? before.filter((m) => m !== parsed.data.module) : owner ? [] : before.filter((m) => m === 'finance');
  await prisma.user.update({ where: { id: target.id }, data: { moduleAccess: [...otherModules(target.moduleAccess), ...next] } });
  await createAuditLog(user.id, 'FINANCE_ACCESS_REMOVED', target.id, 'Employee', { Access: { before: before.join(', ') || 'none', after: next.join(', ') || 'none' } });
  return NextResponse.json({ data: { ok: true, modules: next } });
}
