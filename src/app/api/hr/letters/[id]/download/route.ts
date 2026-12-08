import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSelf } from '@/lib/hrLetters/access';
import { fileResponse, letterFile } from '@/lib/hrLetters/file';
import { letterDataSchema } from '@/lib/hrLetters/types';

export const runtime = 'nodejs';

/** The letter as a PDF (?format=pdf, the default) or Word file (?format=docx). Admins: any letter. Others: their own issued letters, PDF only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireSelf();
  if (error) return error;
  const { id } = await ctx.params;
  const row = await prisma.hrLetter.findUnique({ where: { id }, select: { data: true, userId: true, status: true } });
  const admin = user.role === 'ADMIN';
  if (!row || (!admin && !(row.userId === user.id && row.status !== 'DRAFT'))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = letterDataSchema.safeParse(row.data);
  if (!parsed.success) return NextResponse.json({ error: 'The saved details are incomplete. Open the letter and save it again.' }, { status: 422 });
  const docx = admin && req.nextUrl.searchParams.get('format') === 'docx';
  return fileResponse(await letterFile(parsed.data, docx ? 'docx' : 'pdf'), !docx && !!req.nextUrl.searchParams.get('inline'));
}
