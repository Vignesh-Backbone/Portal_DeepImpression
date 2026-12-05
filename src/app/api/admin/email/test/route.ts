import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { sendEmail } from '@/lib/mailer';
import { emailSetup, explainEmailError } from '@/lib/emailStatus';

/** Admin only: send a test email to yourself and report exactly what happened. */
export async function POST() {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const setup = emailSetup();
  if (!setup.configured) {
    return NextResponse.json({ data: { ok: false, error: 'Email is not set up yet: SMTP_HOST, SMTP_USER and SMTP_PASS are needed in Vercel.' } });
  }
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } });
  if (!me?.email) return NextResponse.json({ data: { ok: false, error: 'Your account has no email address.' } });
  try {
    await sendEmail({
      to: me.email,
      subject: 'Backbone Dungeon portal: test email ✅',
      html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111">
        <h2 style="margin:0 0 8px;color:#2B246D">It works!</h2>
        <p>Hi ${me.name?.split(' ')[0] ?? 'there'}, this is a test from backbone-dungeon.vercel.app.</p>
        <p>Password resets, leave approvals, payslips and other portal emails will be sent from <b>${setup.from}</b>.</p>
      </div>`,
    });
    return NextResponse.json({ data: { ok: true, sentTo: me.email } });
  } catch (e) {
    console.error('test email failed', e);
    return NextResponse.json({ data: { ok: false, error: explainEmailError(e) } });
  }
}
