import { gzipSync } from 'zlib';
import { NextRequest, NextResponse } from 'next/server';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { inRegions } from '@/lib/clientPortal/dashboards';
import { commandCentreAccount, dashboardFiles, loadDashboardPage, loadMarketDashboard } from '@/lib/commandCentreDrive';
import { withDownloads } from '@/lib/dashboardDownload';
import { withLook } from '@/lib/dashboardLook';
import { dashboardBeebiOn, withBeebi } from '@/lib/dashboardBeebi';
import { MARKET, MARKET_KEY, withBrandLogo, withOtherPages } from '@/lib/marketDashboard';
import { prisma } from '@/lib/prisma';
import { istToday } from '@/lib/retail/server';
import { clientRow, clientTotals, type ClientPoRow } from '@/lib/flipkartPo/rules';
import { factsOf } from '@/lib/flipkartPo/server';
import { withPoPanel } from '@/lib/flipkartPo/dashboardPanel';

export const maxDuration = 60;

const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Dashboard</h2><p>${text}</p><p><a href="/client">← Back</a></p></body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });

/** One of the client's own full dashboards, exactly as its engine last saved it on Google Drive. Opens in its own tab. */
export async function GET(req: NextRequest, props: { params: Promise<{ key: string }> }) {
  const { key } = await props.params;
  const { viewer, error } = await clientViewer(req.nextUrl.searchParams.get('as'));
  if (error === 'signed-out') return NextResponse.redirect(new URL('/login', req.url));
  // An address that is not this client's gets the same answer as one that does not exist.
  if (!viewer || !inRegions(dashboardsFor(viewer.client.names), viewer.regions).some((d) => d.key === key)) return note('There is no dashboard at this address.', 404);
  if (!commandCentreAccount()) return note('This dashboard is not available just now. Please try again later.', 503);
  try {
    const page = key.startsWith(MARKET_KEY) ? await loadMarketDashboard(key.slice(MARKET_KEY.length)) : await loadDashboardPage(key);
    if (!page) return note('This dashboard is being prepared. Please check back later.', 404);
    const as = req.nextUrl.searchParams.get('as');
    const label = dashboardsFor(viewer.client.names).find((d) => d.key === key)?.label ?? 'Dashboard';
    const query = as ? `?as=${encodeURIComponent(as)}` : '';
    // A client that sells on purchase orders (Flipkart Minutes, Blinkit) gets them as a tab on its full dashboard too:
    // the same rows as its Orders page. Vineeth, 28 Dec 2026.
    let body = key.startsWith(MARKET_KEY) ? withBrandLogo(page.html, viewer.client.logoUrl) : page.html;
    if (key.startsWith(MARKET_KEY)) {
      // the client's other marketplace pages (BSY: United States, India, UK) are one click away, in the platform bar
      // a client with a page per country (Salpido: India, UAE) keeps them apart: each is opened from its own tile on the home page
      const slug = key.slice(MARKET_KEY.length);
      const others = inRegions(dashboardsFor(viewer.client.names), viewer.regions).filter((d) => d.key.startsWith(MARKET_KEY) && d.key !== key)
        .map((d) => d.key.slice(MARKET_KEY.length)).filter((s) => Object.hasOwn(MARKET, s) && (MARKET[s].region ?? '') === (MARKET[slug]?.region ?? ''))
        .map((s) => ({ label: MARKET[s].label, platform: MARKET[s].platforms[0], href: `/api/client/dashboard/${MARKET_KEY}${s}${query}` }));
      body = withOtherPages(body, MARKET[slug]?.label ?? '', others);
    }
    if (key.startsWith(MARKET_KEY) && viewer.client.orders) {
      const today = istToday();
      const rows = (await prisma.flipkartPo.findMany({ where: { clientId: viewer.client.id }, orderBy: { poDate: 'desc' }, take: 500 })).map((p) => clientRow(factsOf(p), today)).filter((r): r is ClientPoRow => !!r);
      body = withPoPanel(body, rows, clientTotals(rows), `/client/orders${query}`);
    }
    const withMenu = withDownloads(withLook(body),
      dashboardFiles(key, `/api/client/dashboard/${key}`, query), `${viewer.client.name} ${label}`);
    // pilot: Ask Beebi for the clients named in BEEBI_DASHBOARD_CLIENTS
    const html = dashboardBeebiOn(viewer.client.name, process.env.BEEBI_DASHBOARD_CLIENTS, viewer.preview) ? withBeebi(withMenu, `/api/client/dashboard/${encodeURIComponent(key)}/ask${query}`, `${viewer.client.name} ${label}`) : withMenu;
    const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
    if (!/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) return new Response(new Blob([html]).stream(), { headers });
    return new Response(new Uint8Array(gzipSync(html)), { headers: { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
  } catch (e) {
    console.error('client dashboard:', key, (e as Error).message);
    return note('Could not load this dashboard just now. Please try again in a minute.', 502);
  }
}
