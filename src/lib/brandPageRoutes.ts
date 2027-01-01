/** What the staff routes and the brand-login routes of a private brand's extra pages share: they differ only in who may ask. */
import { NextRequest, NextResponse } from 'next/server';
import { brandPerson } from '@/lib/brandPageAccess';
import { cleanChanges } from '@/lib/brandPriceRules';
import { brandPrefix, loadPriceList, savePrices } from '@/lib/brandPrices';
import { pnlPage, pricesPage, recoPage } from '@/lib/brandPagesHtml';
import { applyInputs, monthsOf, pnlOf, rateOf, soldOf, type PnlView } from '@/lib/brandPnl';
import { loadPnlInputs, savePnlInputs } from '@/lib/brandPnlStore';
import { randomUUID } from 'crypto';
import { recosOf } from '@/lib/brandReco';
import { brandBooks, commandCentreAccount, loadMarketSold } from '@/lib/commandCentreDrive';

type Side = 'staff' | 'brand';
const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' };
const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>Dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>Dashboard</h2><p>${text}</p></body>`, { status, headers: HEAD });
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const GONE = 'There is no page at this address.';

export async function pricesGet(req: NextRequest, slug: string, side: Side): Promise<Response> {
  const who = await brandPerson(slug, side);
  if (!who) return note(GONE, 404);
  if (!commandCentreAccount()) return note('This page is not available just now. Please try again later.', 503);
  try {
    const rows = await loadPriceList(slug);
    if (!rows) return note(GONE, 404);
    return new NextResponse(pricesPage({ label: who.label, logo: who.logo, rows, api: who.prices, back: who.dashboard, reco: who.reco, pnl: who.pnl, me: who.name, platform: req.nextUrl.searchParams.get('platform') ?? undefined }), { headers: HEAD });
  } catch (e) {
    console.error('brand prices page:', slug, (e as Error).message);
    return note('Could not load the prices just now. Please try again in a minute.', 502);
  }
}

export async function pricesPost(req: NextRequest, slug: string, side: Side): Promise<Response> {
  const who = await brandPerson(slug, side);
  if (!who) return json({ error: 'Not available. Open the page again and retry.' }, 404);
  const text = await req.text();
  if (text.length > 200_000) return json({ error: 'That is too much to save at once.' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* refused below */ }
  try {
    const list = await loadPriceList(slug);
    if (!list) return json({ error: 'Not available.' }, 404);
    const { ok, error } = cleanChanges(body, list);
    if (error) return json({ error }, 400);
    await savePrices(slug, who.name, ok, list);
    return json({ saved: ok.length });
  } catch (e) {
    console.error('brand prices save:', slug, (e as Error).message);
    return json({ error: 'Could not save just now. Please try again in a minute.' }, 502);
  }
}

export async function recoGet(slug: string, side: Side): Promise<Response> {
  const who = await brandPerson(slug, side);
  if (!who) return note(GONE, 404);
  const prefix = brandPrefix(slug);
  if (!prefix) return note(GONE, 404);
  if (!commandCentreAccount()) return note('This page is not available just now. Please try again later.', 503);
  try {
    const recos = recosOf(prefix, await brandBooks(prefix, /account[\s_-]*reco.*\.xlsx?$/i));
    return new NextResponse(recoPage({ label: who.label, logo: who.logo, recos, back: who.dashboard, prices: who.prices, pnl: who.pnl }), { headers: HEAD });
  } catch (e) {
    console.error('brand reco page:', slug, (e as Error).message);
    return note('Could not load the reconciliation just now. Please try again in a minute.', 502);
  }
}

/** The platforms a brand's P&L covers: those with a price master, and any other it sold on. */
const platformsOf = (list: { platform: string }[], sold: { platform: string }[]) => [...new Set([...list, ...sold].map((x) => x.platform))].sort();

export async function pnlGet(req: NextRequest, slug: string, side: Side): Promise<Response> {
  const who = await brandPerson(slug, side);
  if (!who) return note(GONE, 404);
  if (!commandCentreAccount()) return note('This page is not available just now. Please try again later.', 503);
  try {
    const list = await loadPriceList(slug);
    if (!list) return note(GONE, 404);
    const [sold, inputs] = [soldOf(await loadMarketSold(slug)), await loadPnlInputs(slug)];
    const months = monthsOf(sold), platforms = platformsOf(list, sold), views: Record<string, PnlView> = { '': pnlOf(sold, list, inputs, '') };
    for (const m of months) views[m] = pnlOf(sold, list, inputs, m);
    const asked = req.nextUrl.searchParams.get('month');
    return new NextResponse(pnlPage({ label: who.label, logo: who.logo, views, months, month: asked != null && (asked === '' || months.includes(asked)) ? asked : months[0] ?? '', platforms,
      rates: Object.fromEntries(platforms.map((p) => [p, rateOf(inputs, p)])), api: who.pnl, back: who.dashboard, prices: who.prices, reco: who.reco }), { headers: HEAD });
  } catch (e) {
    console.error('brand pnl page:', slug, (e as Error).message);
    return note('Could not load the profit and loss just now. Please try again in a minute.', 502);
  }
}

export async function pnlPost(req: NextRequest, slug: string, side: Side): Promise<Response> {
  const who = await brandPerson(slug, side);
  if (!who) return json({ error: 'Not available. Open the page again and retry.' }, 404);
  const text = await req.text();
  if (text.length > 100_000) return json({ error: 'That is too much to save at once.' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* refused below */ }
  try {
    const list = await loadPriceList(slug);
    if (!list) return json({ error: 'Not available.' }, 404);
    const platforms = platformsOf(list, soldOf(await loadMarketSold(slug)));
    const { ok, error } = applyInputs(body, await loadPnlInputs(slug), platforms, who.name, new Date().toISOString(), randomUUID);
    if (!ok) return json({ error: error ?? 'Nothing to save.' }, 400);
    await savePnlInputs(slug, ok, who.name);
    return json({ saved: true });
  } catch (e) {
    console.error('brand pnl save:', slug, (e as Error).message);
    return json({ error: 'Could not save just now. Please try again in a minute.' }, 502);
  }
}
