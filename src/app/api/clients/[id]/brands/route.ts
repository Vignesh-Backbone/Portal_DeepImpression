import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';
import { createAuditLog } from '@/lib/audit';
import { MAX_ASINS_PER_BRAND, asinClash, isAsin, readBrands } from '@/lib/clientAccounts';

const schema = z.object({
  brands: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    driveFolderId: z.string().trim().max(120).regex(/^[A-Za-z0-9_-]*$/).nullable().optional(),
    asins: z.array(z.object({ asin: z.string().trim().toUpperCase().refine(isAsin), market: z.string().trim().min(1).max(40) })).max(MAX_ASINS_PER_BRAND),
  })).max(20),
});

/** PUT - the brands sold under this client and the ASINs that belong to each (admin or the account lead). */
export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the brand names and ASINs. An ASIN is 10 letters and digits.' }, { status: 400 });

  const brands = parsed.data.brands.map((b) => {
    const seen = new Set<string>();
    return {
      name: b.name,
      driveFolderId: b.driveFolderId || null,
      asins: b.asins.filter((a) => { const k = `${a.market.toLowerCase()}|${a.asin}`; if (seen.has(k)) return false; seen.add(k); return true; }),
    };
  });
  const names = brands.map((b) => b.name.toLowerCase());
  if (new Set(names).size !== names.length) return NextResponse.json({ error: 'Two brands have the same name.' }, { status: 400 });
  const clash = asinClash(brands);
  if (clash) return NextResponse.json({ error: `${clash.asin} (${clash.market}) is under both ${clash.brands[0]} and ${clash.brands[1]}. A product belongs to one brand.` }, { status: 400 });

  const before = readBrands((await prisma.client.findUnique({ where: { id }, select: { brands: true } }))?.brands);
  await prisma.client.update({ where: { id }, data: { brands: brands as unknown as Prisma.InputJsonValue } });
  const count = (list: typeof brands) => Object.fromEntries(list.map((b) => [b.name, b.asins.length]));
  await createAuditLog(user.id, 'CLIENT_BRANDS_UPDATED', id, 'Client', { asinsPerBrand: { before: count(before as typeof brands), after: count(brands) } });
  return NextResponse.json({ data: brands });
}
