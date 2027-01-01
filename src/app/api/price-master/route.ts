import { NextRequest, NextResponse } from 'next/server';
import { requireCommandCentre } from '@/lib/commandCentreAccess';
import { DriveError } from '@/lib/google/drive';
import { istDayKey } from '@/lib/recurringSchedule';
import { priceBody } from '@/lib/skuMasterBody';
import { loadPriceMaster, savePriceRows } from '@/lib/skuMasterServer';

export const maxDuration = 60;

/** GET ?month=yyyy-MM: the price and cost master of every brand the person may see, with that month's P&L per SKU. */
export async function GET(req: NextRequest) {
  const { scope, error } = await requireCommandCentre();
  if (error) return error;
  try {
    return NextResponse.json({ data: await loadPriceMaster(scope, req.nextUrl.searchParams.get('month'), req.nextUrl.searchParams.get('fresh') === '1') });
  } catch (e) {
    console.error('price-master:', (e as Error).message);
    return NextResponse.json({ error: e instanceof DriveError ? e.message : 'Could not read the sales figures from Google Drive.' }, { status: 502 });
  }
}

/** PUT: prices, platform fees or margin, GST and COGS from a month on. A month that has passed cannot be changed. */
export async function PUT(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  if (user.viewingAs) return NextResponse.json({ error: 'Read-only while viewing as someone else.' }, { status: 403 });
  const p = priceBody.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  if (p.data.month > istDayKey().slice(0, 7)) return NextResponse.json({ error: 'Prices can be set for this month or an earlier one.' }, { status: 400 });
  return NextResponse.json({ data: await savePriceRows(scope, p.data.month, p.data.rows, user.name) });
}
