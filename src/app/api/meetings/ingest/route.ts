import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/requireAuth';
import { ingestMeetings } from '@/lib/meetingIngest';

export const maxDuration = 60;

const meetingSchema = z.object({
  source:      z.enum(['FATHOM', 'WISPR']),
  sourceId:    z.string().trim().min(1).max(300),
  title:       z.string().trim().max(300).default(''),
  startAt:     z.string().max(40).optional(),
  minutes:     z.coerce.number().int().min(0).max(1440).optional(),
  recordedBy:  z.string().trim().max(120).optional(),
  attendees:   z.string().trim().max(500).optional(),
  guestEmails: z.array(z.string().trim().max(200)).max(100).default([]),
  summary:     z.string().max(20000).optional(),
  link:        z.string().trim().max(500).optional(),
  clientId:    z.string().trim().max(40).optional(),
  items:       z.array(z.object({
    text:       z.string().trim().min(1).max(2000),
    owner:      z.string().trim().max(120).optional(),
    ownerEmail: z.string().trim().max(200).optional(),
    momId:      z.string().trim().max(80).optional(),
  })).max(100).default([]),
});
const bodySchema = z.object({ meetings: z.array(meetingSchema).min(1).max(100) });

/**
 * POST — meeting minutes from Fathom and Wispr Flow (sent by n8n, admin token). Each meeting is kept once (by source id)
 * and matched to a client or a sales lead. A new prospect meeting is logged on the lead in the Sales Funnel and a new
 * client meeting on the client's timeline. Answers with the Fathom action points that need a Desk task, as ready
 * task bodies for POST /api/tasks (the Wispr ones already come through the MOM tracker).
 */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  return NextResponse.json({ data: await ingestMeetings(parsed.data.meetings, user.id) });
}
