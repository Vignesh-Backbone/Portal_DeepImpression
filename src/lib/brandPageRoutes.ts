/** What the staff routes and the brand-login routes of a private brand's extra pages share: they differ only in who may ask. */
import { NextRequest, NextResponse } from 'next/server';
import { brandPerson } from '@/lib/brandPageAccess';
import { cleanChanges } from '@/lib/brandPriceRules';
import { brandPrefix, loadPriceList, savePrices } from '@/lib/brandPrices';
import { pricesPage, recoPage } from '@/lib/brandPagesHtml';
import { recosOf } from '@/lib/brandReco';
import { brandBooks, commandCentreAccount } from '@/lib/commandCentreDrive';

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
    return new NextResponse(pricesPage({ label: who.label, logo: who.logo, rows, api: who.prices, back: who.dashboard, reco: who.reco, me: who.name, platform: req.nextUrl.searchParams.get('platform') ?? undefined }), { headers: HEAD });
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
    return new NextResponse(recoPage({ label: who.label, logo: who.logo, recos, back: who.dashboard, prices: who.prices }), { headers: HEAD });
  } catch (e) {
    console.error('brand reco page:', slug, (e as Error).message);
    return note('Could not load the reconciliation just now. Please try again in a minute.', 502);
  }
}
