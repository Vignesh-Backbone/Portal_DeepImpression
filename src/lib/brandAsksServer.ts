/** Makes the KAM's task for something a brand asked (rules: brandAsks.ts), from a WhatsApp group or the client login. */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { generateHumanId } from '@/lib/taskIds';
import { askTitle, replyDue, type AskKind } from '@/lib/brandAsks';

const OPEN = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'];
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export interface AskInput {
  client: { id: string; name: string }; kamId: string; kind: AskKind; title: string;
  /** Who asked and where, and their words: shown to the team on the task. */
  by: string; place: string; words: string; aboutTaskId?: string | null;
  source: 'WHATSAPP' | 'CLIENT_LOGIN'; ref: string; due?: Date | null;
}

/** Null when the KAM already has the same thing open. */
export async function makeAskTask(a: AskInput): Promise<{ id: string; humanId: string; title: string } | null> {
  const title = askTitle(a.kind, a.client.name, a.title);
  const same = await prisma.task.findMany({ where: { clientId: a.client.id, assigneeId: a.kamId, status: { in: OPEN as never[] }, OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }, select: { title: true }, take: 300 });
  if (same.some((t) => squash(t.title) === squash(title))) return null;
  const about = a.aboutTaskId ? await prisma.task.findUnique({ where: { id: a.aboutTaskId }, select: { id: true, humanId: true, title: true, assigneeId: true, status: true } }) : null;
  const description = [
    `${a.by} asked in ${a.place}:`, `"${a.words}"`,
    about ? `It is about ${about.humanId} · ${about.title}.` : null,
    a.kind === 'UPDATE' ? 'Reply to the brand today, then mark this done.' : 'Nobody on the team was named, so it came to you as the brand\'s account lead. Do it or pass it on.',
    'Made by Desk. If it is not needed, delete it.',
  ].filter(Boolean).join('\n\n');
  let task: { id: string; humanId: string } | undefined;
  for (let attempt = 1; attempt <= 5 && !task; attempt++) {
    try {
      task = await prisma.task.create({
        data: { humanId: await generateHumanId(null), title, description, status: 'TO_DO', priority: a.kind === 'UPDATE' ? 'P1' : 'P2', clientId: a.client.id, assigneeId: a.kamId, reporterId: a.kamId, dueDate: a.due ?? replyDue(), estimatedMinutes: a.kind === 'UPDATE' ? 10 : 30, itemType: 'TASK' },
        select: { id: true, humanId: true },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
    }
  }
  if (!task) return null;
  await createTaskHistory({ taskId: task.id, actorId: a.kamId, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', source: a.source, ref: a.ref, place: a.place } }, prisma);
  await createNotification(a.kamId, 'TASK_ASSIGNED', `${a.client.name} ${a.kind === 'UPDATE' ? 'asked for an update' : 'asked for something'}`, a.title, `/tasks?task=${task.id}`);
  if (about) {
    const note = `${a.by} asked for an update on this in ${a.place}: "${a.words}". ${task.humanId} is with the account lead to reply.`;
    await prisma.comment.create({ data: { taskId: about.id, authorId: a.kamId, body: doc(note), bodyText: note } });
    if (about.assigneeId && about.assigneeId !== a.kamId) await createNotification(about.assigneeId, 'SYSTEM', `${a.client.name} asked for an update on ${about.humanId}`, about.title, `/tasks?task=${about.id}`);
  }
  return { ...task, title };
}
