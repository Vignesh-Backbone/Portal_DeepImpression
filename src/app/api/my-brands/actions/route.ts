import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';
import { loadStockFiles } from '@/lib/commandCentreDrive';
import { brandClient, brandLines, syncBrandTasks } from '@/lib/productActionTasks';
import { istDayKey } from '@/lib/recurringSchedule';

export const maxDuration = 60;
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/);

/** GET ?brand=: what to do with each Amazon product of the brand, and whether Desk makes the daily tasks for it. */
export async function GET(req: NextRequest) {
  const { scope, error } = await requireCommandCentre();
  if (error) return error;
  const b = slug.safeParse(req.nextUrl.searchParams.get('brand'));
  if (!b.success || !canSee(scope, b.data)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  try {
    const f = (await loadStockFiles()).get(b.data);
    const setting = await prisma.brandActionSetting.findUnique({ where: { brand: b.data } });
    return NextResponse.json({ data: { runDate: f?.now.runDate ?? null, adsConnected: !!f?.now.ads, earlier: f?.earlier?.runDate ?? null, lines: f ? await brandLines(b.data, f) : [], autoTasks: setting?.autoTasks ?? false, canSwitch: scope.all } });
  } catch (e) {
    console.error('my-brands/actions:', (e as Error).message);
    return NextResponse.json({ error: 'Could not read the stock figures from Google Drive.' }, { status: 502 });
  }
}

const Body = z.object({
  brand: slug,
  products: z.array(z.object({ asin: z.string().trim().regex(/^[A-Za-z0-9._ -]{3,60}$/), state: z.enum(['KEEP', 'SELLOUT']) })).max(300).optional(),
  autoTasks: z.boolean().optional(),
});

/** PATCH: mark products to keep or to sell out (the brand's KAM), or switch the daily tasks on or off (people who see every brand). */
export async function PATCH(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the change.' }, { status: 400 });
  const { brand, products, autoTasks } = p.data;
  if (!canSee(scope, brand)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  if (autoTasks !== undefined && !scope.all) return NextResponse.json({ error: 'Ask Arun, Operations or an admin to switch the daily tasks.' }, { status: 403 });
  for (const x of products ?? []) {
    const id = `${brand}|${x.asin}`, data = { state: x.state, byId: user.id };
    await prisma.brandProduct.upsert({ where: { id }, create: { id, brand, asin: x.asin, ...data }, update: data });
  }
  let tasks: unknown = null;
  if (autoTasks !== undefined) {
    if (autoTasks && !(await brandClient(brand))?.kamId) return NextResponse.json({ error: 'This brand has no active account lead to give the tasks to.' }, { status: 400 });
    await prisma.brandActionSetting.upsert({ where: { brand }, create: { brand, autoTasks, byId: user.id }, update: { autoTasks, byId: user.id } });
    const f = autoTasks ? (await loadStockFiles()).get(brand) : null;
    if (f && f.now.runDate === istDayKey() && f.now.rows.length) tasks = await syncBrandTasks(brand, f);   // today's tasks at once; from then on every morning
  }
  return NextResponse.json({ data: { ok: true, tasks } });
}
