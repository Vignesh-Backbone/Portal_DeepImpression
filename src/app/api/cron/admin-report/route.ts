import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/mailer';
import { buildAdminReport, type Slot } from '@/lib/reports/adminDaily';

/**
 * GET /api/cron/admin-report?slot=morning|evening[&force=1]
 * The admins' attendance + task report, at 10:30 and 19:30 IST on working days.
 * Called on the minute by an external scheduler, with the GitHub Actions schedule as a backup (GitHub can be hours late).
 * Sundays and company holidays are skipped here, so the schedules can simply run Monday to Saturday.
 *
 * - Sent once per slot per day: whichever caller comes first sends, the rest are skipped.
 * - A scheduled call that would arrive late is skipped (morning only until 13:00, evening only until 22:30 IST),
 *   so nobody gets the "morning" report at 7 pm. force=1 (a manual run) ignores both rules.
 */
const WINDOW: Record<Slot, [number, number]> = { morning: [10 * 60 + 15, 13 * 60], evening: [19 * 60 + 15, 22 * 60 + 30] };

function istNow(): { day: string; minutes: number } {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  return { day: ist.toISOString().slice(0, 10), minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  const slot: Slot = req.nextUrl.searchParams.get('slot') === 'evening' ? 'evening' : 'morning';
  const force = req.nextUrl.searchParams.get('force') === '1';

  const { day, minutes } = istNow();
  if (!force && (minutes < WINDOW[slot][0] || minutes > WINDOW[slot][1])) {
    return NextResponse.json({ data: { sent: 0, skipped: `outside the ${slot} window (it would arrive at the wrong time)` } });
  }
  const lockKey = `admin-report:${day}:${slot}`;
  if (!force) {
    try { await prisma.slackPostLog.create({ data: { key: lockKey } }); }
    catch { return NextResponse.json({ data: { sent: 0, skipped: 'already sent for this slot today' } }); }
  }

  const report = await buildAdminReport(slot);
  if (report.skipped) return NextResponse.json({ data: { sent: 0, skipped: report.skipped } });

  let sent = 0;
  const failed: string[] = [];
  for (const to of report.recipients) {
    try { await sendEmail({ to, subject: report.subject, html: report.html }); sent++; }
    catch (e) { failed.push(to); console.error('admin report email failed', to, (e as Error).message); }
  }
  // Nothing went out: free the slot so the next caller (the backup schedule) can try again
  if (sent === 0 && !force) await prisma.slackPostLog.delete({ where: { key: lockKey } }).catch(() => {});
  return NextResponse.json({ data: { slot, sent, failed: failed.length, counts: report.counts } });
}
