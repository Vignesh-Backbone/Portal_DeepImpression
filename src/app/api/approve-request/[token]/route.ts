import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/mailer';
import { clientIp } from '@/lib/loginThrottle';
import { receiptEmail } from '@/lib/emails/approvalRequest';
import { DECISION_LABEL, OTP_MAX_TRIES, isEmail, normPhone, otpMatches, requestState } from '@/lib/approvalRequests';
import { UNANSWERED, findRequestByToken } from '@/lib/approvalRequestsServer';

const schema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'CHANGES']),
  comment:  z.string().trim().max(3000).optional(),
  name:     z.string().trim().min(2, 'Enter your name').max(80),
  method:   z.enum(['email', 'whatsapp']),
  email:    z.string().trim().max(200).optional(),
  code:     z.string().trim().max(10).optional(),
  phone:    z.string().trim().max(30).optional(),
}).refine((d) => d.decision === 'APPROVED' || (d.comment && d.comment.length >= 3), { message: 'Please add a short note saying why', path: ['comment'] });

const fmt = (d: Date) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST';

/**
 * POST — the client's answer, from the public page (no sign-in; the token is the key).
 * An email answer needs the code we sent to that address. A WhatsApp-only answer records the number as given.
 * Records who, when, from which address and browser; tells the KAM and the account lead.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await findRequestByToken(token);
  if (!found) return NextResponse.json({ error: 'This link is not valid.' }, { status: 404 });
  const { req: r, client } = found;
  const state = requestState(r);
  if (state !== 'OPEN') {
    const msg = state === 'EXPIRED' ? 'This link has expired. Ask the team for a new one.' : state === 'REVOKED' ? 'This request was withdrawn by the team.' : 'An answer was already given on this request. Thank you!';
    return NextResponse.json({ error: msg }, { status: 410 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid answer' }, { status: 400 });
  const d = parsed.data;

  let email: string | null = null;
  let phone: string | null = null;
  if (d.method === 'email') {
    email = (d.email ?? '').toLowerCase();
    if (!isEmail(email)) return NextResponse.json({ error: 'Enter your email address.' }, { status: 400 });
    if (!r.otpHash || r.otpEmail !== email) return NextResponse.json({ error: 'Ask for a code for this email first.' }, { status: 400 });
    if (!r.otpExpiresAt || r.otpExpiresAt < new Date()) return NextResponse.json({ error: 'The code has expired. Ask for a new one.' }, { status: 400 });
    if (r.otpTries >= OTP_MAX_TRIES) return NextResponse.json({ error: 'Too many wrong codes. Ask for a new one.' }, { status: 429 });
    if (!otpMatches(r.otpHash, r.id, email, d.code ?? '')) {
      await prisma.approvalRequest.update({ where: { id: r.id }, data: { otpTries: { increment: 1 } } });
      const left = OTP_MAX_TRIES - r.otpTries - 1;
      return NextResponse.json({ error: left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Ask for a new one.' }, { status: 400 });
    }
  } else {
    phone = normPhone(d.phone);
    if (!phone) return NextResponse.json({ error: 'Enter your WhatsApp number with the country code.' }, { status: 400 });
  }

  const now = new Date();
  const ip = clientIp(req.headers);
  // Claim the request first so a double-click can't answer twice
  const claimed = await prisma.approvalRequest.updateMany({
    where: { id: r.id, expiresAt: { gt: now }, ...UNANSWERED },
    data: {
      decision: d.decision, decidedAt: now, comment: d.comment || null,
      approverName: d.name, approverEmail: email, emailVerified: !!email, approverPhone: phone,
      approverIp: ip, approverAgent: (req.headers.get('user-agent') ?? '').slice(0, 300) || null,
      otpHash: null, otpExpiresAt: null,
    },
  });
  if (claimed.count === 0) return NextResponse.json({ error: 'An answer was already given on this request. Thank you!' }, { status: 410 });

  const label = DECISION_LABEL[d.decision];
  const who = `${d.name} (${email ?? `WhatsApp ${phone}, not verified`})`;
  const notifyIds = [...new Set([r.createdById, client.accountLeadId].filter((x): x is string => !!x))];
  const title = `${client.name}: ${label.toLowerCase()} — ${r.title}`.slice(0, 160);
  const body = `${who}${d.comment ? `: ${d.comment.slice(0, 180)}` : ''}`;
  await Promise.all(notifyIds.map((uid) => createNotification(uid, 'SYSTEM', title, body, `/clients/${client.id}?tab=approvals`)));

  if (email) {
    const m = receiptEmail({ name: d.name, decision: label, title: r.title, clientName: client.name, at: fmt(now), comment: d.comment || null });
    try { await sendEmail({ to: email, subject: m.subject, html: m.html }); }
    catch (e) { console.error('[approval-request] receipt email failed', (e as Error).message); }
  }

  return NextResponse.json({ data: { ok: true, decision: d.decision, at: now.toISOString() } });
}
