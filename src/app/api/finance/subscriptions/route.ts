import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { subscriptionCreate } from '@/lib/finance/schemas';
import { createRecurring } from '@/lib/finance/recurring';
import { forecast, renewalsBetween, totals, addMonths, type SubLike } from '@/lib/finance/subscriptions';
import { failure, storeProblem } from '@/lib/finance/guard';
import { istDayKey } from '@/lib/recurringSchedule';
import { createAuditLog } from '@/lib/audit';

/** Every regular payment, the monthly/yearly totals, the next 90 days and a 12-month forecast (read from the index). */
export async function GET() {
  const { error } = await requireFinance('finance');
  if (error) return error;
  const subs = await prisma.subscription.findMany({ orderBy: [{ nextRenewal: 'asc' }] });
  const today = istDayKey();
  const like: SubLike[] = subs.map((s) => ({ id: s.id, name: s.name, amount: s.amount, cycle: s.cycle, nextRenewal: s.nextRenewal, status: s.status, remindDaysBefore: s.remindDaysBefore, remindedFor: s.remindedFor }));
  return NextResponse.json({
    data: {
      subscriptions: subs, today,
      totals: totals(like),
      upcoming: renewalsBetween(like, today, addMonths(today, 3)),
      forecast: forecast(like, today, 12),
    },
  });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireFinance('finance');
  if (error) return error;
  const blocked = await storeProblem();
  if (blocked) return blocked;
  const parsed = subscriptionCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  try {
    const s = await createRecurring(parsed.data, user.id);
    await createAuditLog(user.id, 'RECURRING_CREATED', s.id, 'Subscription');
    return NextResponse.json({ data: s }, { status: 201 });
  } catch (e) { return failure(e); }
}
