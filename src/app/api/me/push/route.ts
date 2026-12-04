import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { pushConfigured, pushToUser } from '@/lib/push';

const subSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys:     z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** GET — whether alerts are available on the server, and how many devices this person has turned on. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const devices = await prisma.pushSubscription.count({ where: { userId: user.id } });
  return NextResponse.json({ data: { available: pushConfigured(), publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null, devices } });
}

/** POST — turn alerts on for this browser/app. Body: the browser's PushSubscription JSON. ?test=1 also sends a test alert. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!pushConfigured()) return NextResponse.json({ error: 'Phone alerts are not set up on the server yet.' }, { status: 503 });

  const parsed = subSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 });
  const { endpoint, keys } = parsed.data;

  // The same browser endpoint always belongs to whoever signed in on it last
  await prisma.pushSubscription.upsert({
    where:  { endpoint },
    update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent: req.headers.get('user-agent')?.slice(0, 200) ?? null },
    create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent: req.headers.get('user-agent')?.slice(0, 200) ?? null },
  });

  if (req.nextUrl.searchParams.get('test') === '1') {
    await pushToUser(user.id, { title: 'Alerts are on', body: 'You will get portal notifications on this device.', url: '/dashboard', tag: 'test' });
  }
  return NextResponse.json({ data: { ok: true } });
}

/** DELETE — turn alerts off for this browser/app. Body: { endpoint }. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const body = await req.json().catch(() => null) as { endpoint?: string } | null;
  if (!body?.endpoint) return NextResponse.json({ error: 'endpoint is required' }, { status: 400 });
  await prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: user.id } });
  return NextResponse.json({ data: { ok: true } });
}
