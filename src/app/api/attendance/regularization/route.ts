import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { format } from 'date-fns';
import { requireAuth } from '@/lib/requireAuth';
import { prisma } from '@/lib/prisma';
import { parseIstTime } from '@/lib/attendance';
import { createNotification } from '@/lib/notifications';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import {
  isEligibleForRegularization,
  validateRegularizationTimes,
  getRegularizationReviewer,
} from '@/lib/regularization';
import {
  regularizationSubmittedHtml,
  regularizationSubmittedSubject,
} from '@/lib/emails/regularization';

const createSchema = z.object({
  date:               z.string().min(1),
  requestedClockIn:   z.string().min(1),
  requestedClockOut:  z.string().optional(),
  regularizationType: z.enum(['FORGOT_CLOCK_IN', 'FORGOT_CLOCK_OUT', 'WRONG_TIME', 'SYSTEM_ERROR', 'ON_FIELD_WORK', 'OTHER']),
  reason:             z.string().min(10, 'Please provide a detailed reason (min 10 characters)').max(300),
});

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const body   = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const targetDate = new Date(parsed.data.date);
  const clockIn    = parseIstTime(parsed.data.requestedClockIn);
  const clockOut   = parsed.data.requestedClockOut ? parseIstTime(parsed.data.requestedClockOut) : undefined;

  const eligibility = isEligibleForRegularization(targetDate);
  if (!eligibility.eligible) return NextResponse.json({ error: eligibility.reason }, { status: 400 });

  const timeCheck = validateRegularizationTimes(clockIn, clockOut);
  if (!timeCheck.valid) return NextResponse.json({ error: timeCheck.reason }, { status: 400 });

  // Max 2 pending
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pendingCount = await (prisma as any).attendanceRegularization.count({
    where: { userId: user.id, status: 'PENDING' },
  });
  if (pendingCount >= 2) {
    return NextResponse.json({
      error: 'You already have 2 pending regularization requests. Please wait for them to be resolved.',
    }, { status: 400 });
  }

  // Check for existing non-terminal request on this date
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const existing = await (prisma as any).attendanceRegularization.findFirst({
    where: { userId: user.id, date: targetDate },
  }) as { id: string; status: string } | null;
  if (existing && !['REJECTED', 'REJECTED_BY_ADMIN', 'WITHDRAWN'].includes(existing.status)) {
    return NextResponse.json({ error: 'A regularization request already exists for this date.' }, { status: 400 });
  }

  const reviewerId = await getRegularizationReviewer(user.id, prisma);

  const emp = await prisma.user.findUnique({
    where:  { id: user.id },
    select: { name: true, email: true, designation: true, department: true },
  });

  const fields = {
    requestedClockIn:   clockIn,
    requestedClockOut:  clockOut ?? null,
    regularizationType: parsed.data.regularizationType,
    reason:             parsed.data.reason,
    reviewerId,
    status:             'PENDING',
  };
  // The database keeps one request per person per date. When an earlier one for this date was rejected or withdrawn,
  // the same row is opened again with the new details; creating a second row used to crash with a server error.
  let request;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    request = existing
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? await (prisma as any).attendanceRegularization.update({
          where: { id: existing.id },
          data:  { ...fields, reviewedAt: null, reviewerRemarks: null, adminId: null, adminReviewedAt: null, adminRemarks: null },
        })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      : await (prisma as any).attendanceRegularization.create({ data: { userId: user.id, date: targetDate, ...fields } });
  } catch (e) {
    console.error('regularization save failed', e);
    const duplicate = (e as { code?: string })?.code === 'P2002';
    return NextResponse.json(
      { error: duplicate ? 'A request for this date already exists. Open My Time to see its status.' : 'Could not save your request just now. Please try again.' },
      { status: duplicate ? 409 : 500 },
    );
  }

  // The request is saved. Telling the reviewer, the admins, Slack and email can take several seconds, so it happens
  // after the answer goes back; a slow mail server used to make this whole request fail with a server error.
  after(async () => { try {
    const loginUrl = process.env.NEXTAUTH_URL ?? 'http://localhost:3000';

    // Notify reviewer (if assigned)
    if (reviewerId) {
      await createNotification(
        reviewerId,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        'REGULARIZATION_REQUEST' as any,
        `${emp?.name ?? 'An employee'} raised an attendance regularization request`,
        `For ${format(targetDate, 'dd MMM yyyy')} — ${parsed.data.regularizationType.replace(/_/g, ' ')}`,
        '/approvals?tab=regularization',
      );
    }

    // Always notify all admins
    const admins = await prisma.user.findMany({
      where:  { role: 'ADMIN', isActive: true },
      select: { id: true, email: true },
    });

    for (const admin of admins) {
      await createNotification(
        admin.id,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        'REGULARIZATION_REQUEST' as any,
        `${emp?.name ?? 'An employee'} raised an attendance regularization request`,
        `For ${format(targetDate, 'dd MMM yyyy')}`,
        '/approvals?tab=regularization',
      );
    }

    // Send email to reviewer + admins (best-effort)
    const emailTargets = [
      ...admins.map((a) => a.email),
      ...(reviewerId
        ? [(await prisma.user.findUnique({ where: { id: reviewerId }, select: { email: true } }))?.email]
        : []),
    ].filter((e): e is string => !!e);

    const uniqueTargets = [...new Set(emailTargets)];
    for (const to of uniqueTargets) {
      try {
        await sendEmail({
          from:    FROM_HEADER,
          to,
          subject: regularizationSubmittedSubject(emp?.name ?? 'Employee'),
          html:    regularizationSubmittedHtml({
            employeeName: emp?.name        ?? 'Employee',
            designation:  emp?.designation ?? '',
            department:   emp?.department  ?? '',
            date:         targetDate,
            type:         parsed.data.regularizationType,
            clockIn,
            clockOut,
            reason:       parsed.data.reason,
            loginUrl,
          }),
        });
      } catch { /* email failure is non-critical */ }
    }
  } catch (e) { console.error('regularization notifications failed', e); } });

  return NextResponse.json({ data: request }, { status: 201 });
}

export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const { searchParams } = req.nextUrl;
  const status = searchParams.get('status') ?? undefined;
  const page   = Math.max(1, parseInt(searchParams.get('page') ?? '1'));
  const limit  = 25;

  const where = {
    userId: user.id,
    ...(status ? { status: status as never } : {}),
  };

  const [data, total] = await Promise.all([
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (prisma as any).attendanceRegularization.findMany({
      where,
      include: {
        reviewer: { select: { id: true, name: true, designation: true } },
        admin:    { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip:    (page - 1) * limit,
      take:    limit,
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (prisma as any).attendanceRegularization.count({ where }),
  ]);

  return NextResponse.json({ data, total, page, limit });
}
