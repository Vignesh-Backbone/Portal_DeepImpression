import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { BADGES, progressOf, type BadgeId, type BadgeProgress } from '@/lib/fun/badges';
import { finishedAt, istDayKey } from '@/lib/fun/home';

/**
 * A person's badges, worked out from real work (tasks, clients, sales leads, Meta Ads),
 * plus what they're working on right now. Anyone signed in can see anyone's badges.
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const userId = req.nextUrl.searchParams.get('userId') || user.id;

  const person = await prisma.user.findFirst({ where: { id: userId }, select: { id: true } });
  if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const notDeleted = { deletedAt: { isSet: false } };
  const yearAgo = new Date(Date.now() - 365 * 86_400_000);

  const [finished, dueTasks, reviewed, heroClients, won, ledClients, working] = await Promise.all([
    prisma.task.count({ where: { ...notDeleted, OR: [{ doneById: userId }, { assigneeId: userId, OR: [{ doneAt: { not: null } }, { closedAt: { not: null } }] }] } }),
    prisma.task.findMany({
      where: { ...notDeleted, assigneeId: userId, dueDate: { not: null }, OR: [{ doneAt: { not: null } }, { closedAt: { not: null } }] },
      select: { dueDate: true, doneAt: true, closedAt: true },
    }),
    prisma.task.count({ where: { ...notDeleted, closedById: userId, NOT: { assigneeId: userId } } }),
    prisma.client.count({ where: { accountLeadId: userId, status: 'ACTIVE', createdAt: { lte: yearAgo } } }),
    prisma.lead.count({ where: { ownerId: userId, stage: 'WON' } }),
    prisma.client.findMany({ where: { accountLeadId: userId }, select: { id: true } }),
    prisma.task.findFirst({
      where: { ...notDeleted, assigneeId: userId, status: 'IN_PROGRESS', ...(userId === user.id || user.role === 'ADMIN' ? {} : { isPrivate: false }) },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, humanId: true, title: true },
    }),
  ]);

  const onTime = dueTasks.filter((t) => {
    const at = finishedAt(t);
    return at && t.dueDate && istDayKey(at) <= istDayKey(t.dueDate);
  }).length;

  // Meta Ads for the clients this person leads: spend, and likes/reactions from the ads
  let spend = 0, reactions = 0;
  if (ledClients.length) {
    const accounts = await prisma.metaAdAccount.findMany({ where: { clientId: { in: ledClients.map((c) => c.id) } }, select: { accountId: true } });
    if (accounts.length) {
      const rows = await prisma.metaInsightDaily.findMany({
        where: { accountId: { in: accounts.map((a) => a.accountId) }, level: 'ACCOUNT' },
        select: { spend: true, actions: true },
      });
      for (const r of rows) {
        spend += r.spend ?? 0;
        const a = (r.actions ?? {}) as Record<string, number>;
        reactions += (Number(a.post_reaction) || 0) + (Number(a.like) || 0);
      }
    }
  }

  const values: Record<BadgeId, number> = { finisher: finished, onTime, reviewer: reviewed, clientHero: heroClients, dealCloser: won, adPro: spend, social: reactions };
  const badges: BadgeProgress[] = BADGES.map((b) => ({ id: b.id, ...progressOf(values[b.id], b.tiers) }));

  return NextResponse.json({ data: { userId, badges, workingOn: working } });
}
