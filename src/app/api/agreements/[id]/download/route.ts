import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAgreements } from '@/lib/agreements/access';
import { agreementDataSchema } from '@/lib/agreements/types';
import { agreementFileName, buildAgreement } from '@/lib/agreements/text';
import { agreementDocx } from '@/lib/agreements/docx';
import { agreementPdf } from '@/lib/agreements/pdf';

export const runtime = 'nodejs';

/** The agreement as a Word file (?format=docx, the default) or a PDF (?format=pdf), drawn fresh from the saved details. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { error } = await requireAgreements();
  if (error) return error;
  const { id } = await ctx.params;
  const row = await prisma.agreement.findUnique({ where: { id }, select: { data: true, version: true } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = agreementDataSchema.safeParse(row.data);
  if (!parsed.success) return NextResponse.json({ error: 'The saved details are incomplete. Open the agreement and save it again.' }, { status: 422 });

  const pdf = req.nextUrl.searchParams.get('format') === 'pdf';
  const name = agreementFileName(parsed.data, row.version);
  const blocks = buildAgreement(parsed.data);
  const bytes = pdf ? await agreementPdf(blocks, name) : await agreementDocx(blocks, name);
  const file = `${name}.${pdf ? 'pdf' : 'docx'}`;
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `${pdf && req.nextUrl.searchParams.get('inline') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file)}`,
      'Cache-Control': 'private, no-store',
    },
  });
}
