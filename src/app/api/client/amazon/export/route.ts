import { NextRequest, NextResponse } from 'next/server';
import { clientViewer } from '@/lib/clientPortal/access';
import { accountsOf, sellerView, vendorView } from '@/lib/amazon/sp/view/data';
import { csv } from '@/lib/amazon/sp/view/shape';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/client/amazon/export?account=&range=&kind= : one table of the client's Amazon page as a spreadsheet file.
 * The same sign-in rule as the page: the client's own logins, or an admin or account lead previewing with ?as=.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const { viewer } = await clientViewer(p.get('as'));
  if (!viewer || viewer.client.reportsOnly) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  try {
    const account = (await accountsOf(viewer.client.id, viewer.regions)).find((a) => a.id === p.get('account'));
    if (!account) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    const kind = p.get('kind') ?? 'daily';
    let head: string[] = [], rows: (string | number | null)[][] = [], range: { from: string; to: string };
    if (account.kind === 'vendor') {
      const v = await vendorView(account, p.get('range')); range = v.range;
      if (kind === 'products') { head = ['ASIN', 'Ordered units', 'Ordered revenue', 'Shipped units', 'Customer returns', 'Page views', 'Conversion %', 'Units at Amazon', 'Units on open POs']; rows = v.products.map((r) => [r.asin, r.units, r.revenue, r.shippedUnits, r.returnedUnits, r.views, r.conversion, r.stock, r.openPo]); }
      else { head = ['Date', 'Ordered units', 'Ordered revenue', 'Shipped units', 'Customer returns', 'Page views']; rows = v.days.map((d) => [d.date, d.units, d.revenue, d.shippedUnits, d.returnedUnits, d.views]); }
    } else {
      const v = await sellerView(account, p.get('range'), new Date(), true); range = v.range;
      if (kind === 'products') { head = ['Product', 'ASIN', 'SKU', 'Units', 'Sales', 'Sessions', 'Page views', 'Conversion %', 'Buy box %', 'Price', 'FBA stock', 'On the way to Amazon']; rows = v.products.map((r) => [r.name, r.asin, r.sku, r.units, r.revenue, r.sessions, r.pageViews, r.conversion, r.buyBox, r.price, r.stock, r.inbound]); }
      else if (kind === 'orders') { head = ['Date', 'Order', 'Product', 'SKU', 'ASIN', 'Units', 'Amount', 'Status', 'Shipped by', 'Delivered to']; rows = v.orders.rows.map((r) => [r.date, r.orderId, r.name, r.sku, r.asin, r.qty, r.amount, r.status, r.channel, r.place]); }
      else if (kind === 'returns') { head = ['Date', 'Order', 'Product', 'SKU', 'ASIN', 'Units', 'Reason', 'Shipped by', 'Condition']; rows = v.returns.rows.map((r) => [r.date, r.orderId, r.name, r.sku, r.asin, r.qty, r.reason, r.channel, r.disposition]); }
      else { head = ['Date', 'Sales', 'Units', 'Order items', 'Sessions', 'Page views']; rows = v.days.map((d) => [d.date, d.revenue, d.units, d.orderItems, d.sessions, d.pageViews]); }
    }
    const what = ['products', 'orders', 'returns'].includes(kind) ? kind : 'daily';
    const name = `amazon-${account.country.toLowerCase()}-${account.kind}-${what}-${range.from}-to-${range.to}.csv`;
    return new NextResponse(csv(head, rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, no-store' } });
  } catch (e) {
    console.error('client amazon export', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
