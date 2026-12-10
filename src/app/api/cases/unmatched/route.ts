import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { createMailCase } from '@/lib/caseMailSync';
import { CASE_PLATFORMS, isOpsLike } from '@/lib/brandCases';
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';
import { createAuditLog } from '@/lib/audit';

const mayFix = (u: { id: string; role: string; department?: string | null }) => isOpsLike(u, SEES_ALL_PEOPLE.has(u.id));

/** GET: case IDs read from mails that named no brand, and the brands to pick from. Ops, admins and Arun. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!mayFix(user)) return NextResponse.json({ error: 'For the Ops team.' }, { status: 403 });
  const [st, clients] = await Promise.all([
    loadCaseMail(),
    prisma.client.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return NextResponse.json({ data: { items: st.unmatched ?? [], clients } });
}

const body = z.union([
  z.object({ caseId: z.string().min(1), clientId: z.string().min(1), platform: z.enum(CASE_PLATFORMS) }),
  z.object({ caseId: z.string().min(1), dismiss: z.literal(true) }),
]);

/** POST { caseId, clientId, platform }: the brand is known, so make the case (and the KAM's task). { caseId, dismiss }: not a case, drop it. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!mayFix(user)) return NextResponse.json({ error: 'For the Ops team.' }, { status: 403 });
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Pick the brand and platform.' }, { status: 400 });
  const st = await loadCaseMail();
  const list = st.unmatched ?? [];
  const item = list.find((u) => u.caseId === parsed.data.caseId);
  if (!item) return NextResponse.json({ error: 'That case ID is no longer in the list.' }, { status: 404 });
  const rest = list.filter((u) => u.caseId !== item.caseId);
  if ('dismiss' in parsed.data) {
    await saveCaseMail({ unmatched: rest });
    await createAuditLog(user.id, 'CASE_MAIL_DISMISSED', item.caseId, 'BrandCase', { caseId: { before: item.caseId, after: null } });
    return NextResponse.json({ data: { dismissed: true } });
  }
  const client = await prisma.client.findUnique({ where: { id: parsed.data.clientId }, select: { id: true, name: true } });
  if (!client) return NextResponse.json({ error: 'Brand not found.' }, { status: 404 });
  const existing = await prisma.brandCase.findFirst({ where: { caseId: item.caseId }, select: { id: true } });
  const made = existing ?? await createMailCase(
    { caseId: item.caseId, clientId: client.id, platform: parsed.data.platform, text: item.text, status: item.status },
    { at: new Date(item.at), subject: item.subject }, { id: user.id, name: user.name },
  );
  await saveCaseMail({ unmatched: rest });
  await createAuditLog(user.id, 'CASE_MAIL_ASSIGNED', made.id, 'BrandCase', { brand: { before: null, after: client.name }, platform: { before: null, after: parsed.data.platform } });
  return NextResponse.json({ data: { id: made.id, existed: !!existing, client: client.name } });
}
