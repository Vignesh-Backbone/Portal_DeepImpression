import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { cleanAsk } from '@/lib/brandAsks';
import { makeAskTask } from '@/lib/brandAsksServer';

const PER_DAY = 10;

/**
 * POST /api/client/ask : a client asks its Backbone team for an update from its own login. It becomes a task for the
 * brand's account lead, due the same working day. Only the client's own login may ask; a staff preview cannot.
 */
export async function POST(req: NextRequest) {
  const { viewer } = await clientViewer(null);
  if (!viewer || viewer.preview) return NextResponse.json({ error: 'Only the brand\'s own login can ask.' }, { status: 403 });
  const body = await req.json().catch(() => null) as { text?: unknown; about?: unknown } | null;
  const text = cleanAsk(body?.text);
  if (!text) return NextResponse.json({ error: 'Write what you would like an update on, in a line or two.' }, { status: 400 });
  const about = String(body?.about ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  try {
    const client = await prisma.client.findUnique({ where: { id: viewer.client.id }, select: { id: true, name: true, accountLeadId: true, accountLead: { select: { isActive: true, name: true } } } });
    if (!client?.accountLeadId || !client.accountLead?.isActive) return NextResponse.json({ error: 'Your account manager is not set in Desk yet. Please write to your Backbone team directly.' }, { status: 409 });
    const since = new Date(Date.now() - 86_400_000);
    const today = await prisma.task.count({ where: { clientId: client.id, createdAt: { gte: since }, description: { contains: 'asked in the client login:' } } });
    if (today >= PER_DAY) return NextResponse.json({ error: 'You have asked several times today. Your team has them all; please give them a little time.' }, { status: 429 });
    const title = `${about ? `${about}: ` : ''}${text}`.slice(0, 110);
    const made = await makeAskTask({
      client, kamId: client.accountLeadId, kind: 'UPDATE', title, by: viewer.name || viewer.email || client.name, place: 'the client login', words: text,
      source: 'CLIENT_LOGIN', ref: `client:${client.id}:${Date.now()}`,
    });
    return NextResponse.json({ data: { sent: true, again: !made, lead: client.accountLead.name } });
  } catch (e) {
    console.error('client ask', (e as Error).message);
    return NextResponse.json({ error: 'Could not send it. Please try again.' }, { status: 500 });
  }
}
