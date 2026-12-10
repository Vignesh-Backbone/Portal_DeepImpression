import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { updateOwnProfileSchema } from '@/lib/validations/employee';
import { getLeaveSummary } from '@/lib/leaveBalance';
import { completeness, toClientDetails } from '@/lib/details/service';
import { cleanTags, istMonthStart, summariseMonth } from '@/lib/workProfile';

// ── GET /api/employees/me ─────────────────────────────────────────────────────
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  try {
    const employee = await prisma.user.findUnique({
      where:  { id: user.id },
      select: {
        id: true, email: true, name: true, role: true,
        department: true, designation: true, phone: true,
        avatarUrl: true, managerId: true, isActive: true,
        employmentType: true, employmentStage: true, probationEndsOn: true, createdAt: true, joiningDate: true,
        fatherName: true, motherName: true,
        parentsPhone: true, bondCertificateSubmitted: true,
        passwordChangedAt: true, passwordSetBy: true,
        mustChangePasswordOnLogin: true,
        marketplaces: true, workSkills: true,
        manager: { select: { id: true, name: true, avatarUrl: true, designation: true } },
        reports: { select: { id: true, name: true, avatarUrl: true, designation: true, department: true } },
        _count:  { select: { leaves: true, tasks: true } },
      },
    });

    if (!employee) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    // How much of the HR details form they have filled in (the numbers themselves are never sent here)
    const detailsRow = await prisma.employeeDetails.findUnique({ where: { userId: user.id } });
    const detailsPercent = completeness(toClientDetails(detailsRow, false)).percent;
    // Office / remote / hybrid, set by HR in the details form (only the label is sent)
    const workLocation = detailsRow?.workLocation ?? null;

    // Paid-leave balance for this accounting year
    const leave = await getLeaveSummary(user.id);
    const leaveBalances = [{
      type: 'EARNED', allowance: leave.carriedForward + leave.earnedSoFar, used: leave.used, remaining: leave.available,
    }];

    // Attendance this month
    const now   = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end   = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
    const attendance = await prisma.attendance.findMany({
      where:  { userId: user.id, date: { gte: start, lte: end } },
      select: { type: true },
    });
    const attendanceSummary = {
      present: attendance.filter((a) => a.type === 'OFFICE').length,
      wfh:     attendance.filter((a) => a.type === 'WFH').length,
      halfDay: attendance.filter((a) => a.type === 'HALF_DAY').length,
      total:   attendance.length,
    };

    // Today's attendance (for status badge)
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const todayRecord = await prisma.attendance.findUnique({
      where:   { userId_date: { userId: user.id, date: today } },
      include: { sessions: { orderBy: { clockIn: 'asc' } } },
    });
    const isClockedIn = todayRecord?.sessions.some((s) => !s.clockOut) ?? false;

    // On leave today
    const onLeaveToday = await prisma.leave.findFirst({
      where: {
        userId:   user.id,
        status:   'APPROVED',
        fromDate: { lte: today },
        toDate:   { gte: today },
      },
    });

    // Recent tasks (5)
    const recentTasks = await prisma.task.findMany({
      where:   { OR: [{ assigneeId: user.id }, { participants: { some: { userId: user.id } } }], deletedAt: { isSet: false } },
      select:  {
        id: true, humanId: true, title: true, status: true,
        priority: true, dueDate: true,
        project: { select: { id: true, name: true, prefix: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take:    5,
    });

    // Work profile: the brands they lead, and their own tasks this month (open ones whenever made)
    const finished = ['DONE', 'VERIFIED', 'CLOSED'] as const;
    const monthStart = istMonthStart(now);
    const [brands, monthTasks] = await Promise.all([
      prisma.client.findMany({
        where:   { accountLeadId: user.id },
        select:  { id: true, name: true, logoUrl: true, status: true, health: true },
        orderBy: { name: 'asc' },
      }),
      prisma.task.findMany({
        where: {
          deletedAt: { isSet: false },
          AND: [
            { OR: [{ assigneeId: user.id }, { participants: { some: { userId: user.id, kind: 'COLLABORATOR' } } }] },
            { OR: [{ status: { notIn: [...finished] } }, { doneAt: { gte: monthStart } }, { closedAt: { gte: monthStart } }] },
          ],
        },
        select: { status: true, dueDate: true, doneAt: true, closedAt: true },
      }),
    ]);
    const monthWork = summariseMonth(monthTasks, now);

    // Recent leaves (5)
    const recentLeaves = await prisma.leave.findMany({
      where:   { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take:    5,
    });

    return NextResponse.json({
      data: {
        ...employee,
        detailsPercent,
        leaveBalances,
        attendanceSummary,
        isClockedIn,
        isOnLeave: !!onLeaveToday,
        recentTasks,
        recentLeaves,
        workLocation,
        brands: brands.sort((a, b) => (a.status === b.status ? 0 : a.status === 'ACTIVE' ? -1 : 1)),
        monthWork,
      },
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// ── PATCH /api/employees/me ───────────────────────────────────────────────────
export async function PATCH(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const body   = await req.json() as unknown;
  const parsed = updateOwnProfileSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const { marketplaces, workSkills, ...rest } = parsed.data;
    const updated = await prisma.user.update({
      where:  { id: user.id },
      data:   {
        ...rest,
        ...(marketplaces ? { marketplaces: cleanTags(marketplaces) } : {}),
        ...(workSkills   ? { workSkills:   cleanTags(workSkills) }   : {}),
      },
      select: { id: true, name: true, phone: true, avatarUrl: true, marketplaces: true, workSkills: true },
    });
    return NextResponse.json({ data: updated });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
