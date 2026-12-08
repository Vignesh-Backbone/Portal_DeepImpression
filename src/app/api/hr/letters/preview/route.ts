import { NextRequest, NextResponse } from 'next/server';
import { requireHr } from '@/lib/hrLetters/access';
import { fileResponse, letterFile } from '@/lib/hrLetters/file';
import { letterDataSchema } from '@/lib/hrLetters/types';

export const runtime = 'nodejs';

/** A PDF of what is typed in the form right now. Nothing is saved. */
export async function POST(req: NextRequest) {
  const { error } = await requireHr();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const parsed = letterDataSchema.safeParse(body?.data);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form.', issues: parsed.error.issues }, { status: 400 });
  return fileResponse(await letterFile(parsed.data, 'pdf'), true);
}
