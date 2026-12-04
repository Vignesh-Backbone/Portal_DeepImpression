import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { requestReset, RESET_TTL_MS } from '@/lib/passwordReset';
import { clientIp } from '@/lib/loginThrottle';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import { resetLinkEmailHtml, resetLinkEmailSubject } from '@/lib/emails/passwordResetLink';

const body = z.object({ email: z.string().email().max(200) });

/** Always the same answer, so this cannot be used to find out who has an account. */
const SAME_ANSWER = { data: { message: 'If that email belongs to an active account, a reset link is on its way. It works once and expires in 30 minutes.' } };

export async function POST(req: NextRequest) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });

  const ip = clientIp(req.headers);
  const base = (process.env.NEXTAUTH_URL ?? new URL(req.url).origin).replace(/\/$/, '');

  // Everything after this runs once the answer is on its way, so the reply is just as fast for an unknown email.
  after(async () => {
    try {
      const r = await requestReset(parsed.data.email, ip);
      if (!r) return;
      await sendEmail({
        from: FROM_HEADER, to: r.user.email, subject: resetLinkEmailSubject(),
        html: resetLinkEmailHtml({ name: r.user.name, link: `${base}/reset-password?token=${encodeURIComponent(r.token)}`, minutes: RESET_TTL_MS / 60_000 }),
      });
    } catch (e) {
      console.error('forgot-password failed', (e as Error).message);
    }
  });
  return NextResponse.json(SAME_ANSWER);
}
