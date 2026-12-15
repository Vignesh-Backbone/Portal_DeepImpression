import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { brandTeam } from '@/lib/chatServer';

/**
 * GET /api/chat/brand-team?clientId=…: the people who work on a brand (its account lead and anyone with a task on it in
 * the last few months), to fill in a brand group, and that brand's group if it already has one.
 */
export async function GET(req: NextRequest) {
  const { error } = await requireAuth();
  if (error) return error;
  const clientId = req.nextUrl.searchParams.get('clientId') ?? '';
  const client = clientId ? await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } }) : null;
  if (!client) return NextResponse.json({ error: 'Pick a brand.' }, { status: 400 });
  const [memberIds, existing] = await Promise.all([
    brandTeam(client.id),
    prisma.chatRoom.findFirst({ where: { clientId: client.id, kind: 'GROUP' }, select: { id: true, name: true, memberIds: true } }),
  ]);
  return NextResponse.json({ data: { clientId: client.id, name: client.name, memberIds, existing } });
}
