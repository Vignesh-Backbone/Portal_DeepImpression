import { prisma } from '@/lib/prisma';

const IST_OFFSET_MS = 330 * 60_000;

/**
 * Days that count as worked for pay, for one person in one month (1-12):
 *  - normal clock-in staff: days with at least one clock-in (attendance dates are IST midnights);
 *  - "works from anywhere" (no clock-in expected): every calendar day except unpaid leave and paid leave
 *    (paid leave is added back by the payroll formula, so the result is the full month minus unpaid leave).
 */
export async function countDaysWorked(
  user: { id: string; attendanceMode: string | null },
  month: number,
  year: number,
  leave: { leaveUsed: number; lopDays: number },
  totalDays: number,
): Promise<number> {
  if (user.attendanceMode === 'ANYWHERE') return Math.max(0, totalDays - leave.lopDays - leave.leaveUsed);
  const from = new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MS);
  const to = new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS);
  const rows = await prisma.attendance.findMany({
    where: { userId: user.id, date: { gte: from, lt: to } },
    select: { _count: { select: { sessions: true } } },
  });
  return rows.filter((r) => r._count.sessions > 0).length;
}
