import { prisma } from '@/lib/prisma';

/** Everything waiting on the Approvals page, so every screen shows the same number. */
export async function approvalCounts(): Promise<{ leaves: number; corrections: number; other: number; total: number }> {
  const PENDING = { where: { status: 'PENDING' as const } };
  const [leaves, corrections, wfh, changes, joining] = await Promise.all([
    prisma.leave.count(PENDING),
    prisma.attendanceRegularization.count(PENDING),
    prisma.wfhRequest.count(PENDING),
    prisma.leaveChange.count(PENDING),
    prisma.joiningDateRequest.count(PENDING),
  ]);
  const other = wfh + changes + joining;
  return { leaves, corrections, other, total: leaves + corrections + other };
}
