import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { checkFathomKey, FathomError } from '@/lib/fathom';
import { connectFathom, disconnectFathom, fathomLink, pullFathom } from '@/lib/fathomSync';

export const maxDuration = 60;

const problem = (e: unknown) => {
  if (!(e instanceof FathomError)) console.error('[fathom]', (e as Error).message);
  return NextResponse.json({ error: e instanceof FathomError ? e.message : 'That did not work. Please try again.' }, { status: e instanceof FathomError && e.code === 'bad_key' ? 400 : 502 });
};

/** GET: is my Fathom connected? Never returns the key. Admins also see who on the team is connected. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const l = await fathomLink(user.id);
  const team = user.role !== 'ADMIN' ? undefined : (await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, fathomLink: true, calendarLink: true }, orderBy: { name: 'asc' } })).map((u) => {
    const f = u.fathomLink as { apiKey?: string; lastError?: string | null } | null, c = u.calendarLink as { refreshToken?: string; canCreate?: boolean } | null;
    return { id: u.id, name: u.name, fathom: !!f?.apiKey, problem: f?.lastError ?? null, calendar: c?.refreshToken ? (c.canCreate ? 'FULL' : 'READ') : 'NO' };
  });
  return NextResponse.json({ data: { connected: !!l, lastPullAt: l?.lastPullAt ?? null, lastError: l?.lastError ?? null, team } });
}

/** PUT { key }: check the key with Fathom and keep it encrypted. */
export async function PUT(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const p = z.object({ key: z.string().trim().min(10).max(500).regex(/^[\x21-\x7e]+$/) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'That does not look like a Fathom key.' }, { status: 400 });
  try { await checkFathomKey(p.data.key); await connectFathom(user.id, p.data.key); return NextResponse.json({ data: { connected: true } }); }
  catch (e) { return problem(e); }
}

/** POST: pull my meetings now. */
export async function POST() {
  const { user, error } = await requireAuth();
  if (error) return error;
  try { return NextResponse.json({ data: await pullFathom(user.id) }); } catch (e) { return problem(e); }
}

/** DELETE: forget my key. Minutes already in Desk stay. */
export async function DELETE() {
  const { user, error } = await requireAuth();
  if (error) return error;
  await disconnectFathom(user.id);
  return NextResponse.json({ data: { connected: false } });
}
