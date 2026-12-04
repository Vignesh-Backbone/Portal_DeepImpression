import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireFinance } from '@/lib/financeAccess';
import { storeStatus } from '@/lib/finance/store';
import { categoryTotals, fyLabel, fyMonths, fyOf, gstTotals, lastMonths, monthlySeries, totalsOf } from '@/lib/finance/ledgerMath';
import { addMonths, emiProgress, kindOf, monthlyEquivalent, renewalsBetween, round2, type SubLike } from '@/lib/finance/subscriptions';
import { istDayKey } from '@/lib/recurringSchedule';

/** Everything the Overview shows. Read from the small index in the database; the records themselves live on Drive. */
export async function GET() {
  const { error } = await requireFinance('finance');
  if (error) return error;

  const today = istDayKey();
  const months = lastMonths(today, 12);
  const fy = fyOf(today);
  const store = await storeStatus();

  const [entries, subs, legacyExpenses, legacyRecurring] = await Promise.all([
    prisma.ledgerEntry.findMany({ where: { date: { gte: `${Math.min(Number(months[0].slice(0, 4)), fy)}-01-01` } } }),
    prisma.subscription.findMany(),
    prisma.expense.count(),
    prisma.subscription.count({ where: { OR: [{ fileId: null }, { fileId: { isSet: false } }] } }),
  ]);
  const thisFy = new Set(fyMonths(fy));
  const fyEntries = entries.filter((e) => thisFy.has(e.date.slice(0, 7)));
  const monthEntries = entries.filter((e) => e.date.startsWith(today.slice(0, 7)));

  const active = subs.filter((s) => s.status === 'ACTIVE');
  const byKind = new Map<string, { monthly: number; count: number }>();
  for (const s of active) {
    const k = kindOf(s.kind);
    const cur = byKind.get(k) ?? { monthly: 0, count: 0 };
    byKind.set(k, { monthly: round2(cur.monthly + monthlyEquivalent(s.amount, s.cycle)), count: cur.count + 1 });
  }
  const like: SubLike[] = subs.map((s) => ({ id: s.id, name: s.name, amount: s.amount, cycle: s.cycle, nextRenewal: s.nextRenewal, status: s.status, remindDaysBefore: s.remindDaysBefore, remindedFor: s.remindedFor }));
  const kindById = new Map(subs.map((s) => [s.id, kindOf(s.kind)]));
  const emiOutstanding = round2(active.reduce((n, s) => n + (emiProgress(s)?.outstanding ?? 0), 0));

  return NextResponse.json({
    data: {
      today,
      store,
      series: monthlySeries(entries, months),
      fy: { label: fyLabel(fy), ...totalsOf(fyEntries), gst: gstTotals(fyEntries), byCategory: categoryTotals(fyEntries, 'OUT') },
      month: { ...totalsOf(monthEntries), out: categoryTotals(monthEntries, 'OUT'), in: categoryTotals(monthEntries, 'IN') },
      committed: {
        monthly: round2([...byKind.values()].reduce((n, k) => n + k.monthly, 0)),
        byKind: [...byKind.entries()].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => b.monthly - a.monthly),
        emiOutstanding,
      },
      upcoming: renewalsBetween(like, today, addMonths(today, 1)).map((r) => ({ ...r, kind: kindById.get(r.subscriptionId) ?? 'SUBSCRIPTION' })),
      legacy: { expenses: legacyExpenses, recurring: legacyRecurring },
    },
  });
}
