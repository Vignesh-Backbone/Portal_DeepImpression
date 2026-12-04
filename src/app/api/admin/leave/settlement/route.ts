import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import { loadSettlement, settleYear, SettleError } from '@/lib/leaveSettlement';
import { fiscalYearLabel, fiscalYearOf } from '@/lib/leavePolicy';
import { istMonth } from '@/lib/leaveBalance';
import { format } from 'date-fns';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Admin: everyone's leave balance at the end of an accounting year, and what has been decided for it. */
export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  const asked = Number(req.nextUrl.searchParams.get('year'));
  const fy    = Number.isInteger(asked) && asked >= 2020 && asked <= 2100 ? asked : fiscalYearOf(istMonth(new Date()));
  try {
    return NextResponse.json({ data: await loadSettlement(fy) });
  } catch (e) {
    console.error('leave settlement load failed', e);
    return NextResponse.json({ error: 'Could not load the year-end leave right now. Please try again.' }, { status: 500 });
  }
}

const bodySchema = z.object({
  fiscalYear: z.number().int().min(2020).max(2100),
  payMonth:   z.number().int().min(1).max(12),
  payYear:    z.number().int().min(2020).max(2101),
  entries:    z.array(z.object({ userId: z.string().min(1), cashOutDays: z.number().min(0).max(366) })).min(1).max(200),
});

/** Admin: carry forward or cash out each person's balance for the year. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the year, the pay month and the days entered.' }, { status: 400 });

  try {
    const results = await settleYear({ ...parsed.data, adminId: user.id });
    const label = fiscalYearLabel(parsed.data.fiscalYear);

    for (const r of results.filter((x) => !x.skipped)) {
      const when = `${MONTHS[parsed.data.payMonth - 1]} ${parsed.data.payYear}`;
      await createNotification(
        r.userId, 'SYSTEM', `Your leave for ${label} is settled`,
        r.cashOut > 0
          ? `${r.carryForward} days carried forward and ${r.cashOut} days cashed out (paid with your ${when} salary).`
          : `${r.carryForward} days carried forward to the new year.`,
        '/attendance/leaves',
      );
    }
    await createAuditLog(user.id, 'LEAVE_YEAR_SETTLED', String(parsed.data.fiscalYear), 'LeaveBalance', {
      Settlement: { before: null, after: `${label}: ${results.filter((x) => !x.skipped).map((r) => `${r.name} cash out ${r.cashOut}, carry ${r.carryForward}`).join('; ')} (${format(new Date(), 'dd MMM yyyy')})` },
    });
    return NextResponse.json({ data: results });
  } catch (e) {
    if (e instanceof SettleError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error('leave settlement failed', e);
    return NextResponse.json({ error: 'Could not settle the year just now. Nothing was changed for anyone it did not finish.' }, { status: 500 });
  }
}
