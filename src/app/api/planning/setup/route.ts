import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { MODELS } from '@/lib/planning';
import { setupId } from '@/lib/planningServer';

export const maxDuration = 60;

const body = z.object({ rows: z.array(z.object({
  brand: z.string().trim().min(1).max(80), platform: z.string().trim().min(1).max(80), sku: z.string().trim().min(1).max(200),
  model: z.enum(MODELS as [string, ...string[]]), casePack: z.number().int().min(1).max(10000),
})).min(1).max(3000) });

/** PUT: how SKUs are fulfilled (FBA, PO based, seller fulfilled) and their case packs. Rows for brands the person cannot see are left out. */
export async function PUT(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const rows = parsed.data.rows.filter((r) => canSee(scope, r.brand));
  for (let i = 0; i < rows.length; i += 25) {
    await Promise.all(rows.slice(i, i + 25).map((r) => {
      const data = { brand: r.brand, platform: r.platform, sku: r.sku, model: r.model, casePack: r.casePack, byId: user.id };
      return prisma.skuSetup.upsert({ where: { id: setupId(r.brand, r.platform, r.sku) }, create: { id: setupId(r.brand, r.platform, r.sku), ...data }, update: data });
    }));
  }
  return NextResponse.json({ data: { saved: rows.length, skipped: parsed.data.rows.length - rows.length } });
}
