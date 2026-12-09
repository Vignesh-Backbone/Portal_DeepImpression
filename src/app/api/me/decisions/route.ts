import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { scopeOf } from '@/lib/commandCentreAccess';
import { commandCentreAccount } from '@/lib/commandCentreDrive';
import { loadKamHome } from '@/lib/kamHomeData';
import { loadPnl } from '@/lib/finance/pnl/server';
import { kindsOf } from '@/lib/finance/pnl/uploaders';
import { lastUploads } from '@/lib/finance/pnl/uploadersDb';
import { renewalsBetween, type SubLike } from '@/lib/finance/subscriptions';
import { istDayKey } from '@/lib/recurringSchedule';
import { approvalDecision, brandDecisions, cashDecisions, rankDecisions, uploadDecisions, type Decision } from '@/lib/decisions';

export const maxDuration = 60;

const plusDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);

/**
 * The few things this person has to decide now, most urgent first. What is looked at depends on who they are:
 * brand calls for a KAM, money calls and approvals for an admin, the weekly finance file for whoever brings it.
 * Each source is read on its own, so one that fails only leaves its own lines out.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const today = istDayKey();
  const isAdmin = user.role === 'ADMIN';
  const missing: string[] = [];

  const brands = async (): Promise<Decision[]> => {
    if (!commandCentreAccount()) return [];
    const scope = await scopeOf(user);
    if (!scope.all && !scope.names.length) return [];
    const home = await loadKamHome(scope);
    return brandDecisions(home.brands, !scope.all);
  };

  const money = async (): Promise<Decision[]> => {
    if (!isAdmin) return [];
    const [pnl, subs, leaves, regs] = await Promise.all([
      loadPnl(),
      prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, amount: true, cycle: true, nextRenewal: true, status: true, remindDaysBefore: true } }),
      prisma.leave.count({ where: { status: 'PENDING' } }),
      prisma.attendanceRegularization.count({ where: { status: 'PENDING' } }),
    ]);
    const asOf = pnl.balances.reduce<string | null>((m, b) => (!m || b.asOf > m ? b.asOf : m), null);
    return [
      ...cashDecisions({
        today, bankTotal: pnl.balances.length ? pnl.bankTotal : null, bankAsOf: asOf, tallyThrough: pnl.tallyThrough,
        receivables: pnl.receivables.map((r) => ({ party: r.party, outstanding: r.outstanding })),
        dueSoon: renewalsBetween(subs as SubLike[], today, plusDays(today, 7)).map((r) => ({ name: r.name, date: r.date, amount: r.amount })),
      }),
      ...approvalDecision(leaves, regs),
    ];
  };

  const uploads = async (): Promise<Decision[]> => {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { finUploads: true } });
    const kinds = kindsOf(row?.finUploads);
    if (!kinds.length) return [];
    return uploadDecisions(kinds, (await lastUploads(kinds)).through, today);
  };

  const parts = await Promise.allSettled([money(), brands(), uploads()]);
  const names = ['money', 'brands', 'uploads'];
  const got = parts.map((p, i) => { if (p.status === 'fulfilled') return p.value; missing.push(names[i]); console.error(`decisions/${names[i]}:`, (p.reason as Error)?.message); return [] as Decision[]; });
  const own = [...got[0], ...got[2]], brand = got[1];
  return NextResponse.json({ data: { items: rankDecisions(own, brand), total: own.length + brand.length, missing } });
}
