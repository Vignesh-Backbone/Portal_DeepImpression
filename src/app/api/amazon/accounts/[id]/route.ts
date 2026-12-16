import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { queueBackfill } from '@/lib/amazon/reportJobs';

const schema = z.object({
  clientId:  z.string().min(1).nullable().optional(),
  brand:     z.string().max(120).nullable().optional(),
  isEnabled: z.boolean().optional(),
  changesEnabled: z.boolean().optional(),
});

function brandNames(brands: unknown): string[] {
  return Array.isArray(brands) ? brands.map((b) => (b as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string' && !!n.trim()) : [];
}

// ── PATCH - link an account to a client (and one of its brands), switch it on/off (admin) ──
// Linking is always a person's decision: nothing is matched by name. Changing the client clears the brand.

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAdmin();
  if (error) return error;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { clientId, brand, isEnabled, changesEnabled } = parsed.data;

  try {
    const before = await prisma.amazonAdAccount.findUnique({ where: { id } });
    if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const finalClientId = clientId !== undefined ? clientId : before.clientId;
    let finalBrand = brand !== undefined ? (brand?.trim() || null) : (clientId !== undefined && clientId !== before.clientId ? null : before.brand);
    if (finalClientId) {
      const client = await prisma.client.findUnique({ where: { id: finalClientId }, select: { id: true, brands: true } });
      if (!client) return NextResponse.json({ error: 'That client does not exist.' }, { status: 400 });
      if (finalBrand && !brandNames(client.brands).includes(finalBrand)) {
        return NextResponse.json({ error: `"${finalBrand}" is not one of this client's brands.` }, { status: 400 });
      }
    } else {
      finalBrand = null;
    }

    const updated = await prisma.amazonAdAccount.update({
      where: { id },
      data: { clientId: finalClientId, brand: finalBrand, ...(isEnabled !== undefined ? { isEnabled, ...(isEnabled ? { hiddenAt: null } : {}) } : {}), ...(changesEnabled !== undefined ? { changesEnabled } : {}) },
      include: { client: { select: { name: true } } },
    });

    // switched on for the first time: queue its history (SP 90 / SB 60 / SD 60 days, all Amazon keeps)
    let backfill = 0;
    if (updated.isEnabled && !before.isEnabled && !updated.backfilledAt) backfill = await queueBackfill(updated);

    await createAuditLog(user.id, 'AMAZON_ACCOUNT_UPDATED', id, 'AmazonAdAccount', {
      ...(before.clientId !== updated.clientId ? { clientId: { before: before.clientId, after: updated.clientId } } : {}),
      ...(before.brand !== updated.brand ? { brand: { before: before.brand, after: updated.brand } } : {}),
      ...(before.isEnabled !== updated.isEnabled ? { isEnabled: { before: before.isEnabled, after: updated.isEnabled } } : {}),
      ...(before.changesEnabled !== updated.changesEnabled ? { changesEnabled: { before: before.changesEnabled, after: updated.changesEnabled } } : {}),
    });

    return NextResponse.json({ data: { id: updated.id, isEnabled: updated.isEnabled, clientId: updated.clientId, clientName: updated.client?.name ?? null, brand: updated.brand, changesEnabled: updated.changesEnabled, backfillQueued: backfill } });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
