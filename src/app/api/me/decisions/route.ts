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
import { approvalDecision, brandDecisions, cashDecisions, leadDecisions, opsMoney, ownerMoney, rankDecisions, uploadDecisions, type CashInput, type Decision } from '@/lib/decisions';
import { alertRole, ROLE_AREAS } from '@/lib/alertOwners';
import { openLeadLines } from '@/lib/finance/leadReplies';

export const maxDuration = 60;

const plusDays = (d: string, n: number) => new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10);

/**
 * The few things this person has to decide now, most urgent first. What is looked at depends on who they are:
 * alertOwners.ts says who gets which alerts; other admins get everything, a KAM their own brands.
 * Each source is read on its own, so one that fails only leaves its own lines out.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const today = istDayKey();
  const isAdmin = user.role === 'ADMIN', role = alertRole(user.id);
  const missing: string[] = [];

  const brands = async (): Promise<Decision[]> => {
    if (!commandCentreAccount()) return [];
    if (role && !ROLE_AREAS[role].length) return [];
    const scope = await scopeOf(user);
    if (!scope.all && !scope.names.length) return [];
    const home = await loadKamHome(scope);
    return brandDecisions(home.brands, !scope.all, role ? ROLE_AREAS[role] : undefined);
  };

  const money = async (): Promise<Decision[]> => {
    if (!isAdmin && role !== 'OPS') return [];
    const approvals = async () => approvalDecision(...await Promise.all([
      prisma.leave.count({ where: { status: 'PENDING' } }),
      prisma.attendanceRegularization.count({ where: { status: 'PENDING' } }),
    ]));
    if (role === 'ADS') return approvals();
    const [pnl, subs] = await Promise.all([
      loadPnl(),
      prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, amount: true, cycle: true, nextRenewal: true, status: true, remindDaysBefore: true } }),
    ]);
    const asOf = pnl.balances.reduce<string | null>((m, b) => (!m || b.asOf > m ? b.asOf : m), null);
    const cash: CashInput = {
      today, bankTotal: pnl.balances.length ? pnl.bankTotal : null, bankAsOf: asOf, tallyThrough: pnl.tallyThrough,
      receivables: pnl.receivables.map((r) => ({ party: r.party, outstanding: r.outstanding })),
      dueSoon: renewalsBetween(subs as SubLike[], today, plusDays(today, 7)).map((r) => ({ name: r.name, date: r.date, amount: r.amount })),
    };
    if (role === 'OPS') return opsMoney(cash);
    if (role === 'OWNER') return ownerMoney(cashDecisions(cash));
    return [...cashDecisions(cash), ...await approvals()];
  };

  const proposals = async (): Promise<Decision[]> => (role === 'OWNER' ? leadDecisions(await openLeadLines(), today) : []);

  const uploads = async (): Promise<Decision[]> => {
    const row = await prisma.user.findUnique({ where: { id: user.id }, select: { finUploads: true } });
    const kinds = kindsOf(row?.finUploads);
    if (!kinds.length) return [];
    return uploadDecisions(kinds, (await lastUploads(kinds)).through, today);
  };

  const parts = await Promise.allSettled([money(), brands(), uploads(), proposals()]);
  const names = ['money', 'brands', 'uploads', 'proposals'];
  const got = parts.map((p, i) => { if (p.status === 'fulfilled') return p.value; missing.push(names[i]); console.error(`decisions/${names[i]}:`, (p.reason as Error)?.message); return [] as Decision[]; });
  const own = [...got[3], ...got[0], ...got[2]], brand = got[1];
  return NextResponse.json({ data: { items: rankDecisions(own, brand), total: own.length + brand.length, missing } });
}
