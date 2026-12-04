import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/requireAuth';
import { createLeaveChange } from '@/lib/wfhService';

const schema = z.object({
  kind: z.enum(['TO_WFH', 'CANCEL_DAYS', 'CHANGE_DATES']),
  fromDate: z.string(), toDate: z.string(), reason: z.string().max(500),
});

/** POST - ask to change one of my approved leaves (switch days to WFH, cancel days, or move it). Any one admin approves. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose what to change, the dates, and say why.' }, { status: 400 });
  const r = await createLeaveChange({ id: user.id, name: user.name }, id, parsed.data.kind, { from: parsed.data.fromDate, to: parsed.data.toDate }, parsed.data.reason);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ data: r.data }, { status: 201 });
}
