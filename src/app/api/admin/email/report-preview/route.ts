import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { sendEmail } from '@/lib/mailer';
import { explainEmailError } from '@/lib/emailStatus';
import { buildAdminReport, type Slot } from '@/lib/reports/adminDaily';

/** Admin only: email ME the morning or evening report right now, to see what it looks like. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const slot: Slot = req.nextUrl.searchParams.get('slot') === 'evening' ? 'evening' : 'morning';
  const report = await buildAdminReport(slot);
  if (report.skipped) return NextResponse.json({ data: { ok: false, error: `Today is a ${report.skipped === 'Sunday' ? 'Sunday' : 'company holiday'}, so there is no report today.` } });
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
  if (!me?.email) return NextResponse.json({ data: { ok: false, error: 'Your account has no email address.' } });
  try {
    await sendEmail({ to: me.email, subject: `[Preview] ${report.subject}`, html: report.html });
    return NextResponse.json({ data: { ok: true, sentTo: me.email } });
  } catch (e) {
    return NextResponse.json({ data: { ok: false, error: explainEmailError(e) } });
  }
}
