import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';

const schema = z.object({ health: z.enum(['GOOD', 'WATCH', 'AT_RISK']).nullable(), healthNote: z.string().trim().max(300).nullable().optional() });

/** PATCH - set how the account is going, with a short reason (admin or the account lead). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose how it is going.' }, { status: 400 });
  const data = await prisma.client.update({ where: { id }, data: { health: parsed.data.health, healthNote: parsed.data.health ? parsed.data.healthNote || null : null }, select: { health: true, healthNote: true } });
  return NextResponse.json({ data });
}
