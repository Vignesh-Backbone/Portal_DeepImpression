import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createWfhRequest } from '@/lib/wfhService';

const schema = z.object({ fromDate: z.string(), toDate: z.string(), reason: z.string().max(500) });

/** GET - my work from home requests, newest first. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const data = await prisma.wfhRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 60 });
  return NextResponse.json({ data });
}

/** POST - ask to work from home on some days. Any one admin approves it. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose the dates and say why.' }, { status: 400 });
  const r = await createWfhRequest({ id: user.id, name: user.name }, { from: parsed.data.fromDate, to: parsed.data.toDate }, parsed.data.reason);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ data: r.data }, { status: 201 });
}
