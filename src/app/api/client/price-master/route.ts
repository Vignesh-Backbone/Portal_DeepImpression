import { NextRequest, NextResponse } from 'next/server';
import { clientViewer } from '@/lib/clientPortal/access';
import { DriveError } from '@/lib/google/drive';
import { istDayKey } from '@/lib/recurringSchedule';
import type { Scope } from '@/lib/commandCentreScope';
import { priceBody } from '@/lib/skuMasterBody';
import { loadPriceMaster, savePriceRows } from '@/lib/skuMasterServer';

export const maxDuration = 60;

/**
 * The brand's own price and cost master. A client sees and fills only its own brands. Like the cost per unit on the
 * Amazon page, this is something the client types in itself, so a save is also taken from the preview: the client's
 * account lead or an admin may fill it for the client. Nothing here changes anything on a platform.
 */
async function who(req: NextRequest) {
  const { viewer } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (!viewer || viewer.client.reportsOnly || viewer.regions.length) return null;
  return { viewer, scope: { all: false, names: viewer.client.names } as Scope };
}

export async function GET(req: NextRequest) {
  const w = await who(req);
  if (!w) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  try {
    return NextResponse.json({ data: await loadPriceMaster(w.scope, req.nextUrl.searchParams.get('month')) });
  } catch (e) {
    console.error('client price-master:', (e as Error).message);
    return NextResponse.json({ error: e instanceof DriveError ? 'The figures are not available just now. Please try again later.' : 'Could not load.' }, { status: 502 });
  }
}

export async function PUT(req: NextRequest) {
  const w = await who(req);
  if (!w) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const p = priceBody.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Check the figures in the file.' }, { status: 400 });
  if (p.data.month > istDayKey().slice(0, 7)) return NextResponse.json({ error: 'Prices can be set for this month or an earlier one.' }, { status: 400 });
  return NextResponse.json({ data: await savePriceRows(w.scope, p.data.month, p.data.rows, `${w.viewer.name || w.viewer.client.name}${w.viewer.preview ? ' (Backbone)' : ''}`) });
}
