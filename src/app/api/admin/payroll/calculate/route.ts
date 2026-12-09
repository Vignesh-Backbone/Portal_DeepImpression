import { STAFF } from '@/lib/staff';
import { NextRequest, NextResponse } from 'next/server';
import { format } from 'date-fns';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { calculatePayrollSchema } from '@/lib/validations/payroll';
import {
  getWorkingDaysInMonth,
  getTotalDaysInMonth,
  calculatePayroll,
} from '@/lib/payroll';
import { payrollLeave, encashmentDueIn } from '@/lib/leaveBalance';
import { cashOutAmount } from '@/lib/leavePolicy';
import { getISTMidnight } from '@/lib/attendance';
import { countDaysWorked } from '@/lib/payroll/daysWorked';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((session.user as any).role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body   = await req.json();
  const parsed = calculatePayrollSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { month, year, employeeId } = parsed.data;
  const workingDays = getWorkingDaysInMonth(month, year);
  const totalDays   = getTotalDaysInMonth(month, year);
  const payPeriod   = format(new Date(year, month - 1, 1), 'MMMM yyyy');
  // Use IST-anchored boundaries so date comparisons match stored attendance dates
  const monthStart  = getISTMidnight(new Date(year, month - 1, 1));
  const monthEnd    = getISTMidnight(new Date(year, month - 1, totalDays));

  // Fetch target employees
  const employees = await prisma.user.findMany({
    where: {
      isActive:  true, ...STAFF,
      deletedAt: { isSet: false },
      ...(employeeId ? { id: employeeId } : {}),
    },
    include: { salary: true },
    orderBy: { name: 'asc' },
  });

  // For employeeId display, get a stable sorted index across ALL active employees
  const allActive = await prisma.user.findMany({
    where:   { isActive: true, ...STAFF, deletedAt: { isSet: false } },
    orderBy: { createdAt: 'asc' },
    select:  { id: true },
  });
  const empIndexMap = new Map(allActive.map((e, i) => [e.id, i + 1]));

  const calculated: { id: string; name: string; netPay: number; status: string }[] = [];
  const errors: string[] = [];

  for (const emp of employees) {
    if (!emp.salary) {
      errors.push(`${emp.name} (${emp.id}): no salary configured`);
      continue;
    }

    // 1. The month's leave, by the company leave rule (1.5 days a month, April to March)
    const leave   = await payrollLeave(emp.id, month, year);
    const dueDays = await encashmentDueIn(emp.id, month, year);
    const encashment = dueDays > 0 ? { days: dueDays, amount: cashOutAmount(dueDays, emp.salary.basic) } : undefined;

    // 2. Run calculation
    const daysWorked = await countDaysWorked(emp, month, year, leave, totalDays);
    // The month's adjustment: the one sent now (single person), otherwise whatever this payslip already had
    const existing = await prisma.payslip.findUnique({ where: { userId_month_year: { userId: emp.id, month, year } }, select: { adjustment: true, adjustmentReason: true } });
    const adjustment = employeeId && parsed.data.adjustment !== undefined
      ? parsed.data.adjustment
      : existing?.adjustment ? { amount: existing.adjustment, reason: existing.adjustmentReason ?? '' } : null;
    const result = calculatePayroll({ salary: emp.salary, workingDays, totalDays, daysWorked, leave, encashment, adjustment });

    const empDisplayId = `EMP${String(empIndexMap.get(emp.id) ?? 999).padStart(3, '0')}`;

    // 4. Upsert payslip (recalculate if already exists)
    const payslip = await prisma.payslip.upsert({
      where:  { userId_month_year: { userId: emp.id, month, year } },
      update: {
        employeeId:         empDisplayId,
        payPeriod,
        payDate:            new Date(),
        employeeName:       emp.name,
        designation:        emp.designation ?? '',
        department:         emp.department  ?? '',
        totalDays,
        workingDays:        result.workingDays,
        paidDays:           result.paidDays,
        lopDays:            result.lopDays,
        earnedLeaveUsed:    result.earnedLeaveUsed,
        earnedLeaveBalance: result.earnedLeaveBalance,
        basic:              result.basic,
        hra:                result.hra,
        conveyance:         result.conveyance,
        medicalAllowance:   result.medicalAllowance,
        specialAllowance:   result.specialAllowance,
        bonus:              result.bonus,
        incentive:          result.incentive,
        leaveEncashment:    result.leaveEncashment,
        leaveEncashmentDays: result.leaveEncashmentDays,
        adjustment:         result.adjustment || null,
        adjustmentReason:   result.adjustmentReason,
        grossEarnings:      result.grossEarnings,
        incomeTax:          result.incomeTax,
        providentFund:      result.providentFund,
        esi:                result.esi,
        professionalTax:    result.professionalTax,
        otherDeductions:    result.otherDeductions,
        lopDeduction:       result.lopDeduction,
        totalDeductions:    result.totalDeductions,
        totalNetPay:        result.totalNetPay,
        amountInWords:      result.amountInWords,
        status:             'DRAFT',
        publishedAt:        null,
      },
      create: {
        userId:             emp.id,
        employeeId:         empDisplayId,
        month,
        year,
        payPeriod,
        payDate:            new Date(),
        employeeName:       emp.name,
        designation:        emp.designation ?? '',
        department:         emp.department  ?? '',
        totalDays,
        workingDays:        result.workingDays,
        paidDays:           result.paidDays,
        lopDays:            result.lopDays,
        earnedLeaveUsed:    result.earnedLeaveUsed,
        earnedLeaveBalance: result.earnedLeaveBalance,
        basic:              result.basic,
        hra:                result.hra,
        conveyance:         result.conveyance,
        medicalAllowance:   result.medicalAllowance,
        specialAllowance:   result.specialAllowance,
        bonus:              result.bonus,
        incentive:          result.incentive,
        leaveEncashment:    result.leaveEncashment,
        leaveEncashmentDays: result.leaveEncashmentDays,
        adjustment:         result.adjustment || null,
        adjustmentReason:   result.adjustmentReason,
        grossEarnings:      result.grossEarnings,
        incomeTax:          result.incomeTax,
        providentFund:      result.providentFund,
        esi:                result.esi,
        professionalTax:    result.professionalTax,
        otherDeductions:    result.otherDeductions,
        lopDeduction:       result.lopDeduction,
        totalDeductions:    result.totalDeductions,
        totalNetPay:        result.totalNetPay,
        amountInWords:      result.amountInWords,
        status:             'DRAFT',
      },
    });

    calculated.push({ id: emp.id, name: emp.name, netPay: result.totalNetPay, status: payslip.status });
  }

  return NextResponse.json({
    data: { calculated: calculated.length, errors, payPeriod, payslips: calculated },
  });
}
