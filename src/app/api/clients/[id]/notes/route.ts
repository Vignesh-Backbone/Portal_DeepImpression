import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadClient } from '@/lib/clientAccess';
import { isContact, noteSchema } from '@/lib/clientRules';

/** POST - write a call, meeting or note on the client's timeline. A call, meeting, email or WhatsApp also updates "last contact". */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  const parsed = noteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the note.' }, { status: 400 });

  const day = parsed.data.occurredAt && /^\d{4}-\d{2}-\d{2}$/.test(parsed.data.occurredAt) ? parsed.data.occurredAt : new Date().toISOString().slice(0, 10);
  const occurredAt = new Date(`${day}T${new Date().toISOString().slice(11, 19)}Z`); // the day they chose, at the time of writing so same-day notes keep their order
  if (occurredAt.getTime() > Date.now() + 86_400_000) return NextResponse.json({ error: 'That date is in the future.' }, { status: 400 });

  const note = await prisma.clientNote.create({ data: { clientId: id, authorId: user.id, kind: parsed.data.kind, body: parsed.data.body, occurredAt } });
  if (isContact(parsed.data.kind) && (!client.lastContactAt || occurredAt > client.lastContactAt)) {
    await prisma.client.update({ where: { id }, data: { lastContactAt: occurredAt } });
  }
  return NextResponse.json({ data: note }, { status: 201 });
}
