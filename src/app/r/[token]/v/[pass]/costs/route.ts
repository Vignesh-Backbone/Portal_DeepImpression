import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { reportForView as reportFor } from '@/lib/clientReports/server';
import { PRIVATE_HEADERS, cleanCosts } from '@/lib/clientReports/rules';

export const dynamic = 'force-dynamic';

// The dashboard runs sandboxed, so to the browser it is a page from nowhere ("null" origin) and its requests carry no
// cookie. What lets a request in is the signed stamp in the address, exactly as for the dashboard's own files.
const HEADERS = { ...PRIVATE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export function OPTIONS() { return new Response(null, { status: 204, headers: HEADERS }); }

/** GET - the fixed costs the brand has saved for this report. */
export async function GET(_req: NextRequest, props: { params: Promise<{ token: string; pass: string }> }) {
  const { token, pass } = await props.params;
  const report = await reportFor(token, pass);
  if (!report) return json({ error: 'Not available.' }, 404);
  return json({ costs: cleanCosts(report.costs) ?? { heads: [] }, savedAt: report.costsUpdatedAt });
}

/** POST { heads: [{ name, amounts: { "2026-11": 12000 } }] } - replaces them. Kept with the report, so next month's version shows them too. */
export async function POST(req: NextRequest, props: { params: Promise<{ token: string; pass: string }> }) {
  const { token, pass } = await props.params;
  const report = await reportFor(token, pass);
  if (!report) return json({ error: 'Not available. Open the report again and retry.' }, 404);
  const text = await req.text();
  if (text.length > 60_000) return json({ error: 'Too much to save.' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* refused below */ }
  const costs = cleanCosts(body);
  if (!costs) return json({ error: 'These costs could not be saved. Check that every head has a name (no two the same) and every amount is a number.' }, 400);
  const saved = await prisma.clientReport.update({ where: { id: report.id }, data: { costs: costs as object, costsUpdatedAt: new Date() }, select: { costsUpdatedAt: true } });
  return json({ costs, savedAt: saved.costsUpdatedAt });
}
