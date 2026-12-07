import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { captureProposal } from '@/lib/finance/leadCaptureServer';

/**
 * Called by the n8n "Proposals → Sales funnel" workflow when a proposal reaches info@ (sent mail BCC'd there, or a
 * WhatsApp proposal forwarded there). Needs the shared secret in the x-capture-key header (LEAD_CAPTURE_SECRET).
 */
const body = z.object({
  channel: z.enum(['EMAIL', 'WHATSAPP']).default('EMAIL'),
  messageId: z.string().max(300).nullish(),
  subject: z.string().max(500).nullish(),
  brand: z.string().max(120).nullish(),
  toEmail: z.string().email().max(200).nullish().or(z.literal('').transform(() => null)),
  toName: z.string().max(120).nullish(),
  valueInr: z.number().positive().nullish(),
});

function allowed(req: Request) {
  const secret = process.env.LEAD_CAPTURE_SECRET ?? '';
  const got = req.headers.get('x-capture-key') ?? '';
  if (secret.length < 24 || got.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(secret));
}

export async function POST(req: Request) {
  if (!allowed(req)) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the details.' }, { status: 400 });
  return NextResponse.json({ data: await captureProposal(p.data) });
}
