import { NextRequest, NextResponse } from 'next/server';
import { clientViewer } from '@/lib/clientPortal/access';
import { accountsOf, adsView, profitView, sellerView, vendorView } from '@/lib/amazon/sp/view/data';
import { BUCKETS, CHARGES, INCOME } from '@/lib/amazon/sp/view/profit';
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
    const adKinds = ['ads-daily', 'ads-campaigns', 'ads-terms', 'team-work'];
    let what = ['products', 'orders', 'returns', 'profit', 'profit-products', ...adKinds].includes(kind) ? kind : 'daily';
    if (account.kind === 'ads' && !adKinds.includes(what)) what = 'ads-daily';
    if (adKinds.includes(what)) {
      const v = await adsView(account, viewer.client.id, p.get('range')); range = v.range;
      const line = (r: { impressions: number; clicks: number; cost: number; sales: number; orders: number; units: number; acos: number | null; roas: number | null; cpc: number | null }) => [r.impressions, r.clicks, r.cost, r.sales, r.orders, r.units, r.acos, r.roas, r.cpc];
      const cols = ['Impressions', 'Clicks', 'Ad spend', 'Ad sales', 'Orders', 'Units', 'ACOS %', 'ROAS', 'Cost per click'];
      if (what === 'ads-campaigns') { head = ['Campaign', 'Ad type', ...cols]; rows = v.campaigns.map((c) => [c.name, c.type, ...line(c)]); }
      else if (what === 'ads-terms') { head = ['Search term', ...cols]; rows = v.terms.map((t) => [t.term, ...line(t)]); }
      else if (what === 'team-work') { head = ['Date', 'What was done', 'Kind', 'Done by']; rows = v.feed.flatMap((d) => d.items.map((i) => [d.day, i.title, i.tag, i.who])); range = { from: v.range.from, to: v.feed[0]?.day && v.feed[0].day > v.range.to ? v.feed[0].day : v.range.to }; }
      else { head = ['Date', 'Ad spend', 'Ad sales']; rows = v.days.map((d) => [d.date, d.cost, d.sales]); }
    } else if (account.kind === 'vendor') {
      const v = await vendorView(account, p.get('range')); range = v.range;
      if (kind === 'products') { head = ['ASIN', 'Ordered units', 'Ordered revenue', 'Shipped units', 'Customer returns', 'Page views', 'Conversion %', 'Units at Amazon', 'Units on open POs']; rows = v.products.map((r) => [r.asin, r.units, r.revenue, r.shippedUnits, r.returnedUnits, r.views, r.conversion, r.stock, r.openPo]); }
      else { head = ['Date', 'Ordered units', 'Ordered revenue', 'Shipped units', 'Customer returns', 'Page views']; rows = v.days.map((d) => [d.date, d.units, d.revenue, d.shippedUnits, d.returnedUnits, d.views]); }
    } else if (account.kind === 'seller' && (kind === 'profit' || kind === 'profit-products')) {
      const v = await profitView(account, p.get('range')); range = v.range;
      if (kind === 'profit') {
        head = ['Head', 'Amount'];
        rows = [...INCOME.map((b) => [BUCKETS[b].label, v.buckets[b]]), ['Income after refunds', v.income], ...CHARGES.map((b) => [BUCKETS[b].label, v.buckets[b]]), ['Amazon charges', v.charges], ['Left after Amazon', v.net],
          ['Cost of goods', v.unitsWithCost ? -v.costOfGoods : null], ['Profit', v.profit], ['Profit % of product sales', v.margin], [BUCKETS.tax.label, v.tax], [BUCKETS.balance.label, v.balance], ['Total of the payout lines', v.paidOut], ['GST on Amazon fees (inside the fees above)', v.gstOnFees]];
      } else {
        head = ['Product', 'SKU', 'ASIN', 'Units sold', 'Product sales', 'Refunds', 'Amazon charges and other', 'Left after Amazon', 'Cost per unit', 'Cost of goods', 'Profit', 'Profit % of sales'];
        rows = v.products.map((r) => [v.names[r.sku]?.name ?? null, r.sku, v.names[r.sku]?.asin ?? null, r.units, r.sales, r.refunds, r.charges, r.net, r.cost, r.costOfGoods, r.profit, r.margin]);
      }
    } else {
      const v = await sellerView(account as typeof account & { kind: 'seller' }, p.get('range'), new Date(), true); range = v.range;
      if (kind === 'products') { head = ['Product', 'ASIN', 'SKU', 'Units', 'Sales', 'Sessions', 'Page views', 'Conversion %', 'Buy box %', 'Price', 'FBA stock', 'On the way to Amazon']; rows = v.products.map((r) => [r.name, r.asin, r.sku, r.units, r.revenue, r.sessions, r.pageViews, r.conversion, r.buyBox, r.price, r.stock, r.inbound]); }
      else if (kind === 'orders') { head = ['Date', 'Order', 'Product', 'SKU', 'ASIN', 'Units', 'Amount', 'Status', 'Shipped by', 'Delivered to']; rows = v.orders.rows.map((r) => [r.date, r.orderId, r.name, r.sku, r.asin, r.qty, r.amount, r.status, r.channel, r.place]); }
      else if (kind === 'returns') { head = ['Date', 'Order', 'Product', 'SKU', 'ASIN', 'Units', 'Reason', 'Shipped by', 'Condition']; rows = v.returns.rows.map((r) => [r.date, r.orderId, r.name, r.sku, r.asin, r.qty, r.reason, r.channel, r.disposition]); }
      else { head = ['Date', 'Sales', 'Units', 'Order items', 'Sessions', 'Page views']; rows = v.days.map((d) => [d.date, d.revenue, d.units, d.orderItems, d.sessions, d.pageViews]); }
    }
    const name = `amazon-${account.country.toLowerCase()}-${account.kind}-${what}-${range.from}-to-${range.to}.csv`;
    return new NextResponse(csv(head, rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'private, no-store' } });
  } catch (e) {
    console.error('client amazon export', (e as Error).message);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
