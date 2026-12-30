import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { OWNER_EMAILS, isOwnerEmail } from '@/lib/owners';
import { AGREEMENTS_OWNER, agreementEmails, cleanEmails, mayOpen, requireAgreements } from '@/lib/agreements/access';

/** May I open Agreements? Used by the sidebar and the page. Never an error, just yes or no. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const no = { data: { allowed: false, canManage: false, owner: AGREEMENTS_OWNER, owners: [] as string[], emails: [] as string[] } };
  if ((await headers()).get('authorization')) return NextResponse.json(no);
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { email: true, isActive: true } });
  const list = await agreementEmails();
  if (!row?.isActive || !mayOpen(row.email, list)) return NextResponse.json(no);
  return NextResponse.json({ data: { allowed: true, canManage: isOwnerEmail(row.email), owner: AGREEMENTS_OWNER, owners: OWNER_EMAILS, emails: list } });
}

/** Only an owner changes who else may open Agreements. */
export async function PUT(req: NextRequest) {
  const { user, error } = await requireAgreements();
  if (error) return error;
  if (!user.isOwner) return NextResponse.json({ error: 'Only an owner can change who has access.' }, { status: 403 });
  const body = await req.json().catch(() => null);
  const emails = cleanEmails(body?.emails);
  await prisma.companySettings.upsert({ where: { id: 'singleton' }, update: { agreementEmails: emails }, create: { id: 'singleton', agreementEmails: emails } });
  return NextResponse.json({ data: { emails } });
}
