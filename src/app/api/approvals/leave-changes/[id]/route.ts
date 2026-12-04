import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/requireAuth';
import { decideLeaveChange } from '@/lib/wfhService';

const schema = z.object({ decision: z.enum(['APPROVE', 'REJECT']), remarks: z.string().max(300).nullable().optional() });

/** PATCH (admin) - approve or reject a change to an approved leave. Any one admin can decide; the first to act wins. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose approve or reject.' }, { status: 400 });
  const r = await decideLeaveChange(user.id, id, parsed.data.decision, parsed.data.remarks);
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: r.status }) : NextResponse.json({ data: r.data });
}
