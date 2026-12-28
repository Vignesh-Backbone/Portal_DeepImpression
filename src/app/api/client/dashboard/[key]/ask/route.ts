import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { getISTDateString } from '@/lib/attendance';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { inRegions } from '@/lib/clientPortal/dashboards';
import { cleanAsk } from '@/lib/clientReports/rules';
import { DASHBOARD_ASK_DAILY, DASHBOARD_BEEBI_SYSTEM, dashboardAskUser, dashboardBeebiOn } from '@/lib/dashboardBeebi';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Ask Beebi on a client's full dashboard (pilot, see dashboardBeebi.ts). The person must be signed in as that client
// (or be staff previewing it) and the dashboard must be one of theirs. Beebi sees only the page text sent with the
// question: no tools, nothing read from Desk.

const MODEL = process.env.BEEBI_CLIENT_MODEL || 'claude-haiku-5-5';
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

/** POST { context, turns: [{ role, text }] } - Beebi's answer from what the dashboard shows. */
export async function POST(req: NextRequest, props: { params: Promise<{ key: string }> }) {
  const { key } = await props.params;
  const { viewer } = await clientViewer(req.nextUrl.searchParams.get('as'));
  // not signed in, not this client's dashboard, or the client is not in the pilot: all the same answer
  if (!viewer || !inRegions(dashboardsFor(viewer.client.names), viewer.regions).some((d) => d.key === key) || !dashboardBeebiOn(viewer.client.name, process.env.BEEBI_DASHBOARD_CLIENTS, viewer.preview)) {
    return json({ error: 'Not available. Open the dashboard again and retry.' }, 404);
  }
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'Beebi is not switched on yet.' }, 503);

  const text = await req.text();
  if (text.length > 80_000) return json({ error: 'That is too long to ask.' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* refused below */ }
  const ask = cleanAsk(body);
  if (!ask) return json({ error: 'Ask a short question about this dashboard.' }, 400);

  // Count the question before asking. One row per client per day; two first questions at the same instant may make
  // two rows, so the day's count is their sum.
  const userId = dashboardAskUser(viewer.client.id), day = getISTDateString();
  let rowId: string;
  try {
    const rows = await prisma.beebiUsage.findMany({ where: { userId, day }, select: { id: true, questions: true } });
    const used = rows.reduce((n, r) => n + r.questions, 0);
    if (used >= DASHBOARD_ASK_DAILY) return json({ error: `Beebi has answered ${DASHBOARD_ASK_DAILY} questions for your dashboards today. Ask again tomorrow.`, left: 0 }, 429);
    rowId = rows[0]
      ? (await prisma.beebiUsage.update({ where: { id: rows[0].id }, data: { questions: { increment: 1 } }, select: { id: true } })).id
      : (await prisma.beebiUsage.create({ data: { userId, day, questions: 1 }, select: { id: true } })).id;
  } catch (e) {
    console.error('[dashboard-beebi] count', e);
    return json({ error: 'Beebi is busy, try again in a minute.' }, 503); // not counted, not asked: nothing was spent
  }

  const workspace = process.env.BEEBI_WORKSPACE_ID;
  const client = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
  let answer = '', input = 0, output = 0;
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: 'low' },
      // the page text is the same for follow-up questions on one tab, so it is cached between them
      system: [{ type: 'text', text: DASHBOARD_BEEBI_SYSTEM }, { type: 'text', text: `DASHBOARD TEXT\n${ask.context}`, cache_control: { type: 'ephemeral' } }],
      messages: ask.turns.map((t) => ({ role: t.role, content: t.text })),
    });
    input = (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
    output = res.usage.output_tokens ?? 0;
    answer = res.stop_reason === 'refusal' ? 'Sorry, I can\'t help with that one.'
      : res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!answer) answer = res.stop_reason === 'max_tokens' ? 'That answer got too long. Try a narrower question.' : 'I could not find that on this page.';
  } catch (e) {
    console.error('[dashboard-beebi]', MODEL, e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    await prisma.beebiUsage.updateMany({ where: { id: rowId, questions: { gt: 0 } }, data: { questions: { decrement: 1 } } }).catch(() => null);
    const msg = e instanceof Anthropic.RateLimitError ? 'Beebi is busy, try again in a minute.'
      : e instanceof Anthropic.AuthenticationError ? 'Beebi is not available right now. Please tell your Backbone account manager.'
      : 'Beebi could not answer just now. Please try again.';
    return json({ error: msg }, 502);
  }

  // the answer is already paid for: a failed note of its size must not lose it
  await prisma.beebiUsage.update({ where: { id: rowId }, data: { inputTokens: { increment: input }, outputTokens: { increment: output } } }).catch(() => null);
  const used = await prisma.beebiUsage.findMany({ where: { userId, day }, select: { questions: true } }).then((r) => r.reduce((n, x) => n + x.questions, 0)).catch(() => null);
  return json({ answer, left: used === null ? undefined : Math.max(0, DASHBOARD_ASK_DAILY - used) });
}
