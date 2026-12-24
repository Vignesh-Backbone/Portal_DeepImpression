import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { createNotification } from '@/lib/notifications';
import { FINANCE_OWNER } from '@/lib/finance/scope';
import { afterReply } from '@/lib/finance/books/keys';
import { notes, requireAsker, type Note } from '@/lib/finance/books/queries';

const LINK = '/finance?tab=questions';
const shape = (q: { id: string; about: string; key: string; title: string; detail: string | null; status: string; askedById: string; askedByName: string; toId: string; toName: string; thread: unknown; createdAt: Date; updatedAt: Date }) =>
  ({ id: q.id, about: q.about, key: q.key, title: q.title, detail: q.detail, status: q.status, askedById: q.askedById, askedBy: q.askedByName, toId: q.toId, to: q.toName, thread: notes(q.thread), at: q.createdAt.toISOString(), updatedAt: q.updatedAt.toISOString() });

/** Finance people: every question, and who can be asked. Anyone else: only the questions put to them. */
export async function GET() {
  const { user, error } = await requireAsker();
  if (error) return error;
  const rows = await prisma.finQuery.findMany({ where: user.finance ? {} : { toId: user.id }, orderBy: { updatedAt: 'desc' }, take: 400 });
  const people = user.finance
    ? (await prisma.user.findMany({ where: { isActive: true, deletedAt: { isSet: false } }, select: { id: true, name: true, designation: true, email: true, moduleAccess: true }, orderBy: { name: 'asc' } }))
        .map((p) => ({ id: p.id, name: p.name, designation: p.designation, finance: p.email === FINANCE_OWNER || p.moduleAccess.includes('finance') }))
    : [];
  return NextResponse.json({ data: { me: user.id, finance: user.finance, queries: rows.map(shape), people } });
}

const ask = z.object({
  about: z.enum(['BANK', 'DUE', 'OTHER']),
  key: z.string().trim().min(1).max(300),
  title: z.string().trim().min(1).max(200),
  detail: z.string().trim().max(600).optional(),
  toId: z.string().min(1, 'Choose who should answer.'),
  question: z.string().trim().min(5, 'Write the question.').max(2000),
});

/** A Finance person asks someone about one entry. That person is told on the bell (no email: the entry is money data). */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAsker();
  if (error) return error;
  if (!user.finance) return NextResponse.json({ error: 'Only Finance people can raise a question.' }, { status: 403 });
  const parsed = ask.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Check the question.' }, { status: 400 });
  const d = parsed.data;
  const to = await prisma.user.findFirst({ where: { id: d.toId, isActive: true }, select: { id: true, name: true } });
  if (!to) return NextResponse.json({ error: 'That person was not found.' }, { status: 400 });
  const first: Note = { byId: user.id, by: user.name, at: new Date().toISOString(), text: d.question };
  const q = await prisma.finQuery.create({ data: { about: d.about, key: d.key, title: d.title, detail: d.detail || null, status: 'OPEN', askedById: user.id, askedByName: user.name, toId: to.id, toName: to.name, thread: [first] as object[] } });
  await createAuditLog(user.id, 'FINANCE_QUESTION_ASKED', q.id, 'FinQuery', { [d.title]: { before: null, after: to.name } });
  if (to.id !== user.id) await createNotification(to.id, 'SYSTEM', 'A finance entry needs your explanation', `${user.name} asks about: ${d.title}`, LINK, { email: false });
  return NextResponse.json({ data: { id: q.id } });
}

const change = z.object({ id: z.string().min(1), text: z.string().trim().max(2000).optional(), action: z.enum(['close', 'reopen']).optional() });

/** A reply (by the person asked, or by a Finance person), or a Finance person closing or reopening the question. */
export async function PATCH(req: NextRequest) {
  const { user, error } = await requireAsker();
  if (error) return error;
  const parsed = change.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the reply.' }, { status: 400 });
  const { id, text, action } = parsed.data;
  const q = await prisma.finQuery.findUnique({ where: { id } });
  if (!q || (!user.finance && q.toId !== user.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (action) {
    if (!user.finance) return NextResponse.json({ error: 'Only Finance people can close a question.' }, { status: 403 });
    const status = action === 'close' ? 'CLOSED' : 'OPEN';
    await prisma.finQuery.update({ where: { id }, data: { status } });
    await createAuditLog(user.id, 'FINANCE_QUESTION_STATUS', id, 'FinQuery', { [q.title]: { before: q.status, after: status } });
    if (status === 'OPEN' && q.toId !== user.id) await createNotification(q.toId, 'SYSTEM', 'A finance question was reopened', `${user.name}: ${q.title}`, LINK, { email: false });
    return NextResponse.json({ data: { status } });
  }
  if (!text || text.length < 2) return NextResponse.json({ error: 'Write the reply.' }, { status: 400 });
  const status = afterReply(q, user.id);
  const thread = [...notes(q.thread), { byId: user.id, by: user.name, at: new Date().toISOString(), text }];
  await prisma.finQuery.update({ where: { id }, data: { thread: thread as object[], status } });
  const tell = status === 'ANSWERED' ? q.askedById : q.toId;
  if (tell !== user.id) await createNotification(tell, 'SYSTEM', status === 'ANSWERED' ? 'A finance question was answered' : 'A finance entry needs your explanation', `${user.name}: ${q.title}`, LINK, { email: false });
  return NextResponse.json({ data: { status } });
}
