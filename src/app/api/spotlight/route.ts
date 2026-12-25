import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { requireAdmin } from '@/lib/requireAdmin';
import { istDayKey, addDays } from '@/lib/fun/home';
import { holidayDayKey, holidayStoredDate } from '@/lib/holidays';
import { planDueDate } from '@/lib/monthlyPlanTasks';
import { istMonth, monthLabel } from '@/lib/budgets/adBudgets';
import {
  buildManaged, istStartOf, orderSpotlight, packManaged, planItem, unpackManaged,
  HOLIDAY_LEAD_DAYS, SPOT_KEY, SPOT_MAX_SAVED, SPOT_NOTE_MAX, SPOT_TITLE_MAX, type SpotItem,
} from '@/lib/spotlight';

/**
 * What the spotlight at the top of Home shows this person, nearest first: Admin-added events and deadlines, a
 * company holiday in the next two weeks, and the plan submission countdown while they have plans still to upload.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const now = new Date();
  const today = istDayKey(now);
  const isAdmin = user.role === 'ADMIN';
  const due = planDueDate(now);

  const [rows, holidays, plansOpen] = await Promise.all([
    prisma.funEntry.findMany({ where: { key: SPOT_KEY }, orderBy: { createdAt: 'desc' }, take: SPOT_MAX_SAVED * 2, select: { id: true, text: true } }),
    prisma.holiday.findMany({
      where: { date: { gte: holidayStoredDate(today), lte: holidayStoredDate(addDays(today, HOLIDAY_LEAD_DAYS)) } },
      orderBy: { date: 'asc' }, take: 3, select: { id: true, date: true, name: true, note: true },
    }),
    // The plan tasks are made on the 25th and fall due on the last day of the month (src/lib/monthlyPlanTasks.ts)
    prisma.task.count({
      where: {
        deletedAt: { isSet: false }, status: { notIn: ['DONE', 'CLOSED'] }, dueDate: due,
        title: { contains: 'SKU-wise plan and forecast' },
        ...(isAdmin ? {} : { assigneeId: user.id }),
      },
    }),
  ]);

  const items: SpotItem[] = [
    ...rows.flatMap((r) => unpackManaged(r.id, r.text) ?? []),
    ...holidays.map((h): SpotItem => ({
      id: `holiday:${h.id}`, kind: 'holiday', title: h.name, at: istStartOf(holidayDayKey(h.date)).toISOString(), allDay: true,
      note: h.note || 'Company holiday', link: '/holidays',
    })),
  ];
  const plan = planItem(plansOpen, due, monthLabel(istMonth(now, 1)), !isAdmin);
  if (plan) items.push(isAdmin ? { ...plan, link: '/tasks/team' } : plan);

  return NextResponse.json({ data: { items: orderSpotlight(items, now), canManage: isAdmin && !user.viewingAs } });
}

const schema = z.object({
  title: z.string().trim().min(2).max(SPOT_TITLE_MAX * 2),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/).nullish().or(z.literal('')),
  kind: z.enum(['event', 'deadline']).optional(),
  note: z.string().max(SPOT_NOTE_MAX * 2).nullish(),
  link: z.string().max(300).nullish(),
});

/** An Admin adds an event or a deadline to the spotlight. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  const item = parsed.success ? buildManaged(parsed.data) : null;
  if (!item) return NextResponse.json({ error: 'Give it a title and a date.' }, { status: 400 });
  if (new Date(item.at).getTime() < istStartOf(istDayKey(new Date())).getTime()) return NextResponse.json({ error: 'That date has already passed.' }, { status: 400 });
  if (parsed.data?.link && !item.link) return NextResponse.json({ error: 'The link must be a Desk page (starting with /) or an https address.' }, { status: 400 });
  if (await prisma.funEntry.count({ where: { key: SPOT_KEY } }) >= SPOT_MAX_SAVED) {
    // Clear what has passed before refusing
    const all = await prisma.funEntry.findMany({ where: { key: SPOT_KEY }, select: { id: true, text: true } });
    const now = new Date();
    const gone = all.filter((r) => orderSpotlight(unpackManaged(r.id, r.text) ? [unpackManaged(r.id, r.text)!] : [], now).length === 0).map((r) => r.id);
    if (gone.length) await prisma.funEntry.deleteMany({ where: { id: { in: gone } } });
    else return NextResponse.json({ error: `The spotlight holds ${SPOT_MAX_SAVED} items. Remove one first.` }, { status: 400 });
  }
  const row = await prisma.funEntry.create({ data: { key: SPOT_KEY, userId: user.id, text: packManaged(item) }, select: { id: true } });
  return NextResponse.json({ data: { id: row.id } });
}

/** An Admin takes an item off the spotlight. */
export async function DELETE(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const row = id ? await prisma.funEntry.findFirst({ where: { id, key: SPOT_KEY }, select: { id: true } }) : null;
  if (!row) return NextResponse.json({ error: 'That item is no longer there.' }, { status: 404 });
  await prisma.funEntry.delete({ where: { id: row.id } });
  return NextResponse.json({ data: { ok: true } });
}
