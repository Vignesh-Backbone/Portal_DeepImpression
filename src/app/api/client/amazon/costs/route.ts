import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientViewer } from '@/lib/clientPortal/access';
import { accountsOf, saveCosts } from '@/lib/amazon/sp/view/data';
import { readCost } from '@/lib/amazon/sp/view/profit';

const schema = z.object({ account: z.string().min(1).max(60), costs: z.array(z.object({ sku: z.string().trim().min(1).max(80), cost: z.union([z.string().max(20), z.number(), z.null()]) })).min(1).max(1000) });

/**
 * POST /api/client/amazon/costs : the cost of one unit, by SKU, for the profit view. It changes nothing on Amazon.
 * The client enters its own costs from its own login. Unlike the other client routes this one also accepts the preview:
 * the client's account lead or an admin may enter the costs for it (Vineeth, 27 Dec 2026: staff or client).
 */
export async function POST(req: NextRequest) {
  const { viewer } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (!viewer || viewer.client.reportsOnly) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Check the costs.' }, { status: 400 });
  try {
    const account = (await accountsOf(viewer.client.id, viewer.regions)).find((a) => a.id === p.data.account);
    if (!account || account.kind !== 'seller') return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    const costs: { sku: string; cost: number | null }[] = [];
    for (const c of p.data.costs) {
      const r = readCost(c.cost);
      if (!r.ok) return NextResponse.json({ error: `The cost for ${c.sku} is not a number.` }, { status: 400 });
      costs.push({ sku: c.sku, cost: r.value });
    }
    const saved = await saveCosts(account.id, costs, `${viewer.name || viewer.client.name}${viewer.preview ? ' (Backbone)' : ''}`);
    return NextResponse.json({ data: { saved } });
  } catch (e) {
    console.error('client amazon costs', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
