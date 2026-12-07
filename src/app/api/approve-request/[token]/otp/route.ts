import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/mailer';
import { otpEmail } from '@/lib/emails/approvalRequest';
import { OTP_MAX_SENDS, OTP_MINUTES, isEmail, maskEmail, newOtp, otpHash, requestState } from '@/lib/approvalRequests';
import { UNANSWERED, findRequestByToken } from '@/lib/approvalRequestsServer';

const schema = z.object({ email: z.string().trim().max(200).refine(isEmail, 'Enter a valid email address') });

/** POST — email a 6-digit code to the person answering, to prove the address is theirs. Public: the token is the key. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findRequestByToken(token);
  if (!found) return NextResponse.json({ error: 'This link is not valid.' }, { status: 404 });
  const { req: r } = found;
  if (requestState(r) !== 'OPEN') return NextResponse.json({ error: 'This request can no longer be answered.' }, { status: 410 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Enter a valid email address' }, { status: 400 });
  const email = parsed.data.email.toLowerCase();

  if (r.otpSends >= OTP_MAX_SENDS) return NextResponse.json({ error: 'Too many codes were sent for this link. Ask the team for a new link.' }, { status: 429 });
  // At most one code every 30 seconds
  const sentAt = r.otpExpiresAt ? r.otpExpiresAt.getTime() - OTP_MINUTES * 60_000 : 0;
  if (Date.now() - sentAt < 30_000) return NextResponse.json({ error: 'A code was just sent. Wait half a minute before asking for another.' }, { status: 429 });

  const code = newOtp();
  const saved = await prisma.approvalRequest.updateMany({
    where: { id: r.id, otpSends: r.otpSends, ...UNANSWERED },
    data: { otpHash: otpHash(r.id, email, code), otpEmail: email, otpExpiresAt: new Date(Date.now() + OTP_MINUTES * 60_000), otpTries: 0, otpSends: { increment: 1 } },
  });
  if (saved.count === 0) return NextResponse.json({ error: 'Please try again.' }, { status: 409 });

  const m = otpEmail({ code, title: r.title, minutes: OTP_MINUTES });
  try { await sendEmail({ to: email, subject: m.subject, html: m.html }); }
  catch (e) {
    console.error('[approval-request] code email failed', (e as Error).message);
    return NextResponse.json({ error: 'We could not send the email. Check the address, or try again in a minute.' }, { status: 502 });
  }
  return NextResponse.json({ data: { sentTo: maskEmail(email), minutes: OTP_MINUTES } });
}
