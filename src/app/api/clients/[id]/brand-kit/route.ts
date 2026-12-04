import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { canManageClient, forbidden, loadClient } from '@/lib/clientAccess';
import { brandKitSchema } from '@/lib/clientRules';

/** PUT - save the brand kit: colours, fonts, tone of voice, do and don't, useful links (admin or the account lead). */
export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, client, error } = await loadClient(id);
  if (error) return error;
  if (!canManageClient(user, client)) return forbidden();
  const parsed = brandKitSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the brand kit.' }, { status: 400 });
  await prisma.client.update({ where: { id }, data: { brandKit: parsed.data as unknown as Prisma.InputJsonValue } });
  return NextResponse.json({ data: parsed.data });
}
