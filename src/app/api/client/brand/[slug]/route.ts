import { gzipSync } from 'zlib';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { brandViewer } from '@/lib/clientPortal/brandViewer';
import { commandCentreAccount, loadMarketDashboard } from '@/lib/commandCentreDrive';
import { withBrandLinks } from '@/lib/brandPagesHtml';
import { brandExtraPaths, brandPagePath } from '@/lib/nonClients';
import { withLook } from '@/lib/dashboardLook';
import { MARKET, withBrandLogo } from '@/lib/marketDashboard';

export const dynamic = 'force-dynamic';
const extraLinks = (dashboard: string) => { const x = brandExtraPaths(dashboard); return [{ label: 'Profit and loss', href: x.pnl }, { label: 'Prices and costs', href: x.prices }, { label: 'Account reconciliation', href: x.reco }]; };
export const maxDuration = 60;

const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Dashboard</h2><p>${text}</p><p><a href="/client">← Back</a></p></body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });

/**
 * A private brand's dashboard (HAMMER) for the brand's own logins: the people Vineeth or Prejith added under
 * "Non-client dashboards". A login opens its own brand's page and no other; staff open theirs at /api/brand-dashboard.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const viewer = await brandViewer();
  if (!viewer) {
    if (!(await auth())) return NextResponse.redirect(new URL('/login', req.url));
    return note('There is no dashboard at this address.', 404);
  }
  // another brand's address gets the same answer as one that does not exist
  if (viewer.slug !== slug || !Object.hasOwn(MARKET, slug)) return note('There is no dashboard at this address.', 404);
  if (!commandCentreAccount()) return note('This dashboard is not available just now. Please try again later.', 503);
  try {
    const page = await loadMarketDashboard(slug, false, true);
    if (!page) return note('This dashboard is being prepared. Please check back later.', 404);
    const html = withBrandLinks(withLook(withBrandLogo(page.html, MARKET[slug].logo)), extraLinks(brandPagePath(slug)));
    const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
    if (!/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) return new Response(new Blob([html]).stream(), { headers });
    return new Response(new Uint8Array(gzipSync(html)), { headers: { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
  } catch (e) {
    console.error('brand login dashboard:', slug, (e as Error).message);
    return note('Could not load this dashboard just now. Please try again in a minute.', 502);
  }
}
