import { STAFF } from '@/lib/staff';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { can } from '@/lib/permissions';
import { getISTMidnight } from '@/lib/attendance';
import type { TaskStatus } from '@prisma/client';

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const today = getISTMidnight();

  try {
    const totalEmployees = await prisma.user.count({ where: { isActive: true, ...STAFF } });

    const presentToday = await prisma.attendance.count({
      where: { date: today, sessions: { some: {} } },
    });

    const onLeave = await prisma.leave.count({
      where: { status: 'APPROVED', fromDate: { lte: today }, toDate: { gte: today } },
    });

    const openTasks = can.viewAllTasks(user.role)
      ? await prisma.task.count({ where: { itemType: 'TASK', status: { notIn: ['DONE', 'CLOSED'] }, deletedAt: { isSet: false } } })
      : await prisma.task.count({ where: { itemType: 'TASK', OR: [{ assigneeId: user.id }, { participants: { some: { userId: user.id } } }], status: { notIn: ['DONE', 'CLOSED'] }, deletedAt: { isSet: false } } });

    const pendingApprovals = can.viewApprovals(user.role)
      ? (await prisma.leave.count({ where: { status: 'PENDING' } }))
        + (await prisma.wfhRequest.count({ where: { status: 'PENDING' } }))
        + (await prisma.leaveChange.count({ where: { status: 'PENDING' } }))
      : null;

    const openBugs = can.viewAllTasks(user.role)
      ? await prisma.task.count({ where: { itemType: 'BUG', status: { notIn: ['DONE', 'CLOSED'] }, deletedAt: { isSet: false } } })
      : null;
    const criticalBugs = can.viewAllTasks(user.role)
      ? await prisma.task.count({ where: { itemType: 'BUG', severity: 'CRITICAL', status: { notIn: ['DONE', 'CLOSED'] }, deletedAt: { isSet: false } } })
      : null;
    const readyForQACount = await prisma.task.count({ where: { status: { in: ['INTERNAL_REVIEW', 'CLIENT_REVIEW'] }, deletedAt: { isSet: false } } });

    return NextResponse.json({
      data: { totalEmployees, presentToday, onLeave, openTasks, pendingApprovals, openBugs, criticalBugs, readyForQACount },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
