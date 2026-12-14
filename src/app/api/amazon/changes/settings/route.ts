import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { changesBlocked, SETTINGS_ID } from '@/lib/amazon/changes/service';

// GET   - is Desk allowed to change Amazon right now? (anyone signed in)
// PATCH - the kill switch (admin): { paused: true, reason? } stops every apply at once; undo still works.

export async function GET() {
  const { error } = await requireAuth();
  if (error) return error;
  const s = await prisma.amazonAdsSettings.findUnique({ where: { id: SETTINGS_ID } });
  return NextResponse.json({ data: { paused: !!s?.changesPaused, reason: s?.pauseReason ?? null, pausedAt: s?.pausedAt ?? null, blocked: await changesBlocked() } });
}

const schema = z.object({ paused: z.boolean(), reason: z.string().max(300).optional() });

export async function PATCH(req: NextRequest) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Send { paused: true|false, reason? }' }, { status: 400 });
  const { paused, reason } = parsed.data;
  const data = { changesPaused: paused, pausedById: paused ? user.id : null, pausedAt: paused ? new Date() : null, pauseReason: paused ? reason ?? null : null };
  await prisma.amazonAdsSettings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...data }, update: data });
  await createAuditLog(user.id, paused ? 'AMAZON_CHANGES_PAUSED' : 'AMAZON_CHANGES_RESUMED', SETTINGS_ID, 'AmazonAdsSettings', reason ? { reason: { before: null, after: reason } } : undefined);
  return NextResponse.json({ data: { paused, reason: data.pauseReason } });
}
