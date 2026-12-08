import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { emailOf, requireHr, requireSelf } from '@/lib/hrLetters/access';
import { hrMailbox } from '@/lib/hrLetters/send';
import { letterDataSchema } from '@/lib/hrLetters/types';

const LIST = {
  id: true, kind: true, personName: true, personEmail: true, userId: true, status: true, sentAt: true, sentTo: true, sentByName: true,
  createdByName: true, updatedByName: true, createdAt: true, updatedAt: true,
} as const;

/** Admins get every letter; everyone else only their own, once issued or sent. */
export async function GET() {
  const { user, error } = await requireSelf();
  if (error) return error;
  if (user.role !== 'ADMIN') {
    const data = await prisma.hrLetter.findMany({
      where: { userId: user.id, status: { in: ['ISSUED', 'SENT'] } },
      select: { id: true, kind: true, personName: true, status: true, updatedAt: true }, orderBy: { updatedAt: 'desc' }, take: 100,
    });
    return NextResponse.json({ data, admin: false });
  }
  const [data, mine] = await Promise.all([
    prisma.hrLetter.findMany({ select: LIST, orderBy: { updatedAt: 'desc' }, take: 500 }),
    emailOf(user.id),
  ]);
  const mailbox = hrMailbox();
  return NextResponse.json({ data, admin: true, mailbox: { address: mailbox, canSend: !!mailbox && mailbox === mine && !user.viewingAs } });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireHr();
  if (error) return error;
  const body = await req.json().catch(() => null);
  const parsed = letterDataSchema.safeParse(body?.data);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the form.', issues: parsed.error.issues }, { status: 400 });
  const userId = typeof body?.userId === 'string' && body.userId ? body.userId : null;
  if (userId && !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) return NextResponse.json({ error: 'That employee was not found.' }, { status: 400 });
  const d = parsed.data;
  const created = await prisma.hrLetter.create({
    data: { kind: d.kind, personName: d.name, personEmail: d.email || null, userId, data: d, createdById: user.id, createdByName: user.name },
    select: LIST,
  });
  return NextResponse.json({ data: created }, { status: 201 });
}
