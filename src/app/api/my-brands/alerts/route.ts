import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canSee, requireCommandCentre } from '@/lib/commandCentreAccess';

const Body = z.object({
  brand: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,60}$/), key: z.string().trim().min(3).max(200), title: z.string().trim().min(1).max(300),
  tone: z.enum(['bad', 'warn']), status: z.enum(['WORKING', 'HANDLED', 'OPEN']), note: z.string().trim().max(1000).default(''),
}).refine((b) => b.status === 'OPEN' || b.note.length >= 3, { message: 'Write what you did or are doing.' });

/** POST: an update on one brand alert: being worked on, handled (off the count for 3 days) or open again. Every update is kept. */
export async function POST(req: NextRequest) {
  const { user, scope, error } = await requireCommandCentre();
  if (error) return error;
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Check the update.' }, { status: 400 });
  if (!canSee(scope, p.data.brand)) return NextResponse.json({ error: 'This brand is not one of yours.' }, { status: 403 });
  const row = await prisma.brandAlertUpdate.create({ data: { ...p.data, byId: user.id, byName: user.name ?? 'Someone' } });
  return NextResponse.json({ data: { id: row.id } }, { status: 201 });
}
