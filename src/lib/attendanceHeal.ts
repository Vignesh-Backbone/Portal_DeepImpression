import type { PrismaClient } from '@prisma/client';

/**
 * A forgotten clock-out leaves a session open. When the person's regularization for that day is approved, the
 * regularized session becomes the record of the day, so the stray open one must stop counting as "still working"
 * (it showed as an endless active session on the timeline). It is kept, as a zero-length punch with a note.
 * Returns how many were closed. Pass an attendance id to heal one day, or nothing to sweep every regularized day.
 */
export async function closeSessionsReplacedByRegularization(prisma: PrismaClient, attendanceId?: string): Promise<number> {
  const regularized = await prisma.attendanceSession.findMany({
    where:  { isRegularized: true, ...(attendanceId ? { attendanceId } : {}) },
    select: { attendanceId: true },
  });
  const ids = [...new Set(regularized.map((s) => s.attendanceId))];
  if (!ids.length) return 0;

  const stray = await prisma.attendanceSession.findMany({
    // An open session was saved without a clock-out field at all, which `clockOut: null` alone does not match on MongoDB.
    where:  { attendanceId: { in: ids }, isRegularized: false, OR: [{ clockOut: null }, { clockOut: { isSet: false } }] },
    select: { id: true, clockIn: true },
  });
  for (const s of stray) {
    await prisma.attendanceSession.update({
      where: { id: s.id },
      data:  { clockOut: s.clockIn, durationMins: 0, note: 'Replaced by an approved regularization' },
    });
  }
  return stray.length;
}
