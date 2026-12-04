import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadClient } from '@/lib/clientAccess';

/** DELETE - remove a note you wrote (admins can remove any). "Last contact" is recalculated from what is left. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string; noteId: string }> }) {
  const { id, noteId } = await props.params;
  const { user, error } = await loadClient(id);
  if (error) return error;
  const note = await prisma.clientNote.findFirst({ where: { id: noteId, clientId: id } });
  if (!note) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (note.authorId !== user.id && user.role !== 'ADMIN') return NextResponse.json({ error: 'You can only remove notes you wrote.' }, { status: 403 });
  await prisma.clientNote.delete({ where: { id: noteId } });
  const latest = await prisma.clientNote.findFirst({ where: { clientId: id, kind: { not: 'NOTE' } }, orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } });
  await prisma.client.update({ where: { id }, data: { lastContactAt: latest?.occurredAt ?? null } });
  return NextResponse.json({ data: { ok: true } });
}
