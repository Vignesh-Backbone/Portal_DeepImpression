import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { postDailyCelebrations } from '@/lib/slack/mirror';
import { runWeeklyBackup } from '@/lib/backup';
import { closeSessionsReplacedByRegularization } from '@/lib/attendanceHeal';
import { runFinanceReminders } from '@/lib/finance/reminders';
import { runRecurringTasks } from '@/lib/recurring';

/**
 * GET /api/cron/offer-reminders
 *
 * "Anyone" tasks that nobody has accepted yet and that are due within the next 24 hours
 * (or today) get a reminder: every person it was offered to, plus whoever set it up.
 * Each task is reminded once. Scheduled daily in vercel.json.
 *
 * Auth: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; manual callers can use the
 * `x-cron-secret` header or `?secret=` like the other cron route.
 */
export const maxDuration = 60; // the Sunday backup needs more than the default 10 seconds

export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;

  const now        = new Date();
  const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const horizon    = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  // Today's recurring tasks (one per template per day; skipped while the last one is still open)
  await runRecurringTasks(now).catch((e) => console.error('recurring tasks failed', e));

  // Subscription renewals and sales follow-ups (to the admins who can open the finance section)
  await runFinanceReminders(now).catch((e) => console.error('finance reminders failed', e));

  // Tidy-up: a forgotten clock-out that was later regularized should not stay open forever.
  await closeSessionsReplacedByRegularization(prisma).catch((e) => console.error('attendance tidy-up failed', e));

  try {
    const tasks = await prisma.task.findMany({
      where: {
        deletedAt:       { isSet: false },
        assignMode:      'OFFER',
        status:          { notIn: ['CLOSED', 'DONE'] },
        offerRemindedAt: { isSet: false },
        dueDate:         { gte: startToday, lte: horizon },
      },
      select: {
        id: true, humanId: true, title: true, reporterId: true, dueDate: true,
        participants: { where: { kind: 'OFFEREE' }, select: { userId: true } },
      },
    });

    for (const t of tasks) {
      const audience = new Set<string>([t.reporterId, ...t.participants.map((p) => p.userId)]);
      await Promise.all([...audience].map((uid) =>
        createNotification(
          uid,
          'TASK_OFFER_REMINDER',
          `Nobody has taken ${t.humanId} yet`,
          `"${t.title}" is due within 24 hours and is still waiting for someone to accept it.`,
          `/tasks?task=${t.id}`,
        ),
      ));
      await prisma.task.update({ where: { id: t.id }, data: { offerRemindedAt: new Date() } });
    }

    // The same morning run also posts today's birthdays and anniversaries to Slack (does nothing if Slack is not connected).
    const celebrations = await postDailyCelebrations().catch(() => ({ posted: false }));

    // Sundays: save the weekly backup to Google Drive (does nothing if Drive is not connected)
    const backup = await runWeeklyBackup().catch(() => ({ ran: false }));

    return NextResponse.json({ reminded: tasks.length, celebrations, backup });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
