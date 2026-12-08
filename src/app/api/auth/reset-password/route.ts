import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { checkToken, completeReset } from '@/lib/passwordReset';
import { checkPasswordStrength } from '@/lib/passwordUtils';
import { createAuditLog } from '@/lib/audit';
import { sendEmail, FROM_HEADER } from '@/lib/mailer';
import { passwordChangedEmailHtml, passwordChangedEmailSubject } from '@/lib/emails/passwordResetLink';

/** GET ?token=... : is the link still good? (so the page can say so before asking for a password) */
export async function GET(req: NextRequest) {
  const check = await checkToken(req.nextUrl.searchParams.get('token') ?? '');
  return NextResponse.json({ data: { valid: check.ok } });
}

const body = z.object({ token: z.string().min(20).max(200), password: z.string().min(10, 'Use at least 10 characters').max(128) });

/** POST { token, password } : set the new password and use the link up. */
export async function POST(req: NextRequest) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the link and the password.' }, { status: 400 });
  if (checkPasswordStrength(parsed.data.password).score < 2) {
    return NextResponse.json({ error: 'Password too weak. Add uppercase letters, numbers or symbols.' }, { status: 400 });
  }

  const done = await completeReset(parsed.data.token, parsed.data.password);
  if (!done.ok) return NextResponse.json({ error: 'This link has expired or was already used. Ask for a new one.' }, { status: 400 });

  if (!done.client) await createAuditLog(done.userId, 'PASSWORD_RESET_BY_LINK', done.userId, 'Employee');
  const base = (process.env.NEXTAUTH_URL ?? new URL(req.url).origin).replace(/\/$/, '');
  after(async () => {
    await sendEmail({ from: FROM_HEADER, to: done.email, subject: passwordChangedEmailSubject(), html: passwordChangedEmailHtml({ name: done.name, loginUrl: `${base}/login` }) })
      .catch((e) => console.error('password-changed email failed', (e as Error).message));
  });
  return NextResponse.json({ data: { ok: true } });
}
