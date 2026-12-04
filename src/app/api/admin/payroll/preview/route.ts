import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import {
  getWorkingDaysInMonth,
  getTotalDaysInMonth,
  getSundaysInMonth,
  calculatePayroll,
} from '@/lib/payroll';
import { payrollLeave, encashmentDueIn } from '@/lib/leaveBalance';
import { cashOutAmount } from '@/lib/leavePolicy';
import { countDaysWorked } from '@/lib/payroll/daysWorked';

const schema = z.object({
  employeeId: z.string(),
  month:      z.number().int().min(1).max(12),
  year:       z.number().int().min(2020),
  adjustment: z.object({ amount: z.number().min(-10_000_000).max(10_000_000), reason: z.string().max(200) }).nullable().optional(),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((session.user as any).role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body   = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { employeeId, month, year } = parsed.data;
  const saved = await prisma.payslip.findUnique({ where: { userId_month_year: { userId: employeeId, month, year } }, select: { adjustment: true, adjustmentReason: true } });
  const adjustment = parsed.data.adjustment !== undefined
    ? parsed.data.adjustment
    : saved?.adjustment ? { amount: saved.adjustment, reason: saved.adjustmentReason ?? '' } : null;

  const emp = await prisma.user.findUnique({
    where:   { id: employeeId },
    include: { salary: true },
  });
  if (!emp) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  if (!emp.salary) return NextResponse.json({ error: 'No salary configured for this employee' }, { status: 422 });

  const workingDays = getWorkingDaysInMonth(month, year);
  const totalDays   = getTotalDaysInMonth(month, year);
  const sundays     = getSundaysInMonth(month, year);
  const monthStart  = new Date(year, month - 1, 1);
  const monthEnd    = new Date(year, month - 1, totalDays);

  // Get all approved leaves overlapping this month
  const leaves = await prisma.leave.findMany({
    where: {
      userId:   emp.id,
      status:   'APPROVED',
      fromDate: { lte: monthEnd },
      toDate:   { gte: monthStart },
    },
  });

  const leave = await payrollLeave(emp.id, month, year);
  const dueDays = await encashmentDueIn(emp.id, month, year);
  const encashment = dueDays > 0 ? { days: dueDays, amount: cashOutAmount(dueDays, emp.salary.basic) } : undefined;

  const daysWorked = await countDaysWorked(emp, month, year, leave, totalDays);
  const result = calculatePayroll({ salary: emp.salary, workingDays, totalDays, daysWorked, leave, encashment, adjustment });

  return NextResponse.json({
    data: {
      ...result,
      totalDays,
      sundays,
      daysWorked,
      leaveTakenDays:       leave.leaveTakenDays,
      earnedLeaveAvailable: leave.availableBefore,
      eligibilityNote:      leave.eligibilityNote,
      salary: emp.salary,
    },
  });
}
