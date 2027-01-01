import { gzipSync } from 'zlib';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { commandCentreAccount, loadMarketDashboard } from '@/lib/commandCentreDrive';
import { withBeebi } from '@/lib/dashboardBeebi';
import { withBrandLinks } from '@/lib/brandPagesHtml';
import { brandExtraPaths } from '@/lib/nonClients';
import { withLook } from '@/lib/dashboardLook';
import { MARKET, mayOpenPrivate, withBrandLogo } from '@/lib/marketDashboard';

const extraLinks = (dashboard: string) => { const x = brandExtraPaths(dashboard); return [{ label: 'Profit and loss', href: x.pnl }, { label: 'Prices and costs', href: x.prices }, { label: 'Account reconciliation', href: x.reco }]; };
export const maxDuration = 60;

const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Dashboard</h2><p>${text}</p><p><a href="/dashboard">← Back</a></p></body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });

/**
 * A private brand dashboard (HAMMER): a full Marketplace Dashboard that belongs to no client and is opened only by the
 * people named on it in MARKET (`onlyFor`). Being an admin is not enough, and an admin looking at the Desk as someone
 * else does not get it either. Anyone else gets the same answer as for an address that does not exist.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error.status === 401 ? NextResponse.redirect(new URL('/login', req.url)) : note('There is no dashboard at this address.', 404);
  if (user.viewingAs || !mayOpenPrivate(slug, user.id)) return note('There is no dashboard at this address.', 404);
  if (!commandCentreAccount()) return note('This dashboard is not available just now: Google Drive is not connected.', 503);
  try {
    const page = await loadMarketDashboard(slug, req.nextUrl.searchParams.get('fresh') === '1', true);
    if (!page) return note('This dashboard could not be prepared. Its layout page was not found on Google Drive.', 404);
    // Ask Beebi, for the page's own people (Vineeth, 1 Jan 2027): it reads what the open tab shows, nothing else
    const html = withBeebi(withBrandLinks(withLook(withBrandLogo(page.html, MARKET[slug].logo)), extraLinks(`/api/brand-dashboard/${encodeURIComponent(slug)}`)), `/api/brand-dashboard/${encodeURIComponent(slug)}/ask`, `${MARKET[slug].label} dashboard`);
    const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
    if (!/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) return new Response(new Blob([html]).stream(), { headers });
    return new Response(new Uint8Array(gzipSync(html)), { headers: { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
  } catch (e) {
    console.error('brand dashboard:', slug, (e as Error).message);
    return note('Could not load this dashboard just now. Please try again in a minute.', 502);
  }
}
