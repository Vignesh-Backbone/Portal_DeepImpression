import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/mailer';
import { leaveApprovedHtml, leaveApprovedSubject } from '@/lib/emails/leaveApproved';
import { leaveTypeLabel } from '@/lib/constants';
import { countWorkingDaysInRange } from '@/lib/payroll';
import { getHolidayKeySet } from '@/lib/holidaysDb';

export async function PATCH(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;

  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const leave = await prisma.leave.findUnique({
      where:   { id: params.id },
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    if (!leave) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (leave.status !== 'PENDING') {
      return NextResponse.json({ error: 'Leave is no longer pending' }, { status: 409 });
    }

    const approver = await prisma.user.findUnique({
      where:  { id: user.id },
      select: { name: true },
    });

    // ── Payroll: count working days (Mon–Sat only) in leave period ────────────
    // Company holidays inside the range are not leave days.
    const holidayKeys = await getHolidayKeySet(new Date(leave.fromDate), new Date(leave.toDate));
    const workingDaysCount = countWorkingDaysInRange(
      new Date(leave.fromDate),
      new Date(leave.toDate),
      holidayKeys,
    );

    // Update leave record with the day count + status. How much of it the balance covers (and how much is
    // unpaid) is worked out month by month by the leave rule (src/lib/leaveBalance.ts), the same for the
    // leave screens and for payroll, so nothing is stored per balance here.
    const updated = await prisma.leave.update({
      where: { id: params.id },
      data:  { status: 'APPROVED', approvedBy: user.id, workingDaysCount },
    });

    // ── Notifications & email ──────────────────────────────────────────────
    const typeLabel = leaveTypeLabel(leave.type);
    await createNotification(
      leave.userId,
      'LEAVE_APPROVED',
      'Leave Approved',
      `Your ${typeLabel} has been approved by ${approver?.name ?? 'Admin'}.`,
      '/attendance/leaves',
    );

    try {
      await sendEmail({
        to:      leave.user.email,
        subject: leaveApprovedSubject(leave.type),
        html:    leaveApprovedHtml({
          employeeName: leave.user.name,
          leaveType:    leave.type,
          fromDate:     leave.fromDate,
          toDate:       leave.toDate,
          days:         leave.days,
          managerName:  approver?.name ?? 'Admin',
        }),
      });
    } catch {
      console.error('[approvals] Failed to send approval email for leave', params.id);
    }

    return NextResponse.json({ data: updated });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
