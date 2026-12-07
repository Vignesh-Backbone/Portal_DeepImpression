import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { commandCentreAccount, loadBoatPage } from '@/lib/commandCentreDrive';

export const maxDuration = 60;

const note = (text: string, status: number) => new NextResponse(
  `<!doctype html><meta charset="utf-8"><title>boAt dashboard</title><body style="font:16px/1.5 system-ui;margin:3rem auto;max-width:36rem;padding:0 1rem;color:#2B236C"><h2>boAt dashboard</h2><p>${text}</p><p><a href="/command-centre">← Command Centre</a></p></body>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });

/**
 * Admin only: boAt's full dashboard (Noon UAE, Noon KSA, Amazon UAE), exactly as its engine saved it on Google Drive
 * this morning. It is a whole page of its own, so it opens in its own tab. Sent as a stream because it is several MB.
 */
export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error.status === 401 ? NextResponse.redirect(new URL('/login', req.url)) : note('Only admins can open this page.', 403);
  if (!commandCentreAccount()) return note('The Command Centre is not connected to Google Drive yet.', 503);
  try {
    const page = await loadBoatPage(req.nextUrl.searchParams.get('fresh') === '1');
    if (!page) return note('The first cloud run has not saved the dashboard yet. It runs every morning at 9:45.', 404);
    return new Response(new Blob([page.html]).stream(), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    console.error('command-centre boat:', (e as Error).message);
    return note('Could not read the boAt dashboard from Google Drive. Try again in a minute.', 502);
  }
}
