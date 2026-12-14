/**
 * Reads the mails copied to info@ and moves the sender's own open tasks forward when a mail shows the work happened
 * (rules and prompt in taskMail.ts). Each mail is read once (its Gmail id is remembered). Every move leaves a comment
 * on the task quoting the mail, a history line, and a bell note for the assignee when someone else's mail moved it.
 */
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { isPortalMail, cleanBody } from '@/lib/caseMail';
import { getMessage, listMessages, loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { acceptMoves, moveNote, REPORT_MOVES, STATUS_WORDS, TASK_MAIL_QUERY, TASK_MAIL_SYSTEM, taskMailPrompt, type MailTask, type TaskStatus } from '@/lib/taskMail';

/** Matching a mail to tasks is a short read: a mid-size model is plenty. TASK_MAIL_MODEL overrides it. */
const MODEL = process.env.TASK_MAIL_MODEL || 'claude-sonnet-5-5';
const OPEN = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'];
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export interface TaskScanResult { scanned: number; read: number; moved: number; moves: { humanId: string; to: string; subject: string }[]; errors?: number; skipped?: string }

export async function scanTaskMail(days = 2, budgetMs = 50_000): Promise<TaskScanResult> {
  const out: TaskScanResult = { scanned: 0, read: 0, moved: 0, moves: [] };
  if (!process.env.ANTHROPIC_API_KEY) return { ...out, skipped: 'no ANTHROPIC_API_KEY' };
  const t0 = Date.now();
  const st = await loadCaseMail();
  const seen = new Set(st.taskMailSeen ?? []);
  const fresh: string[] = [];
  const workspace = process.env.BEEBI_WORKSPACE_ID;
  const ai = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});

  let token: string | undefined;
  outer: do {
    const page = await listMessages(TASK_MAIL_QUERY(days), token);
    for (const id of page.ids) {
      if (Date.now() - t0 > budgetMs) break outer;
      out.scanned++;
      if (seen.has(id)) continue;
      try { await readOne(id); } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('task mail', id, (e as Error).message); continue; }
      fresh.push(id); seen.add(id);
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs);

  await saveCaseMail({ taskMailSeen: [...fresh.reverse(), ...(st.taskMailSeen ?? [])].slice(0, 1000), lastTaskScan: { at: new Date().toISOString(), scanned: out.scanned, moved: out.moved } });
  return out;

  async function readOne(id: string) {
      const mail = await getMessage(id);
      if (isPortalMail(mail.body)) return;
      const sender = await prisma.user.findFirst({ where: { email: { equals: mail.fromEmail, mode: 'insensitive' }, isActive: true }, select: { id: true, name: true } });
      if (!sender) return; // only the team's own mails move tasks
      const rows = await prisma.task.findMany({
        where: {
          deletedAt: null, status: { in: OPEN as never[] }, createdAt: { lte: mail.at },
          OR: [{ assigneeId: sender.id }, { participants: { some: { userId: sender.id } } }],
        },
        select: { id: true, humanId: true, title: true, description: true, status: true, dueDate: true, assigneeId: true, assignMode: true, client: { select: { name: true } } },
        take: 60, orderBy: { dueDate: 'asc' },
      }).then((all) => all.filter((r) => r.assignMode !== 'TOGETHER' && r.assignMode !== 'OFFER')); // shared tasks move by their parts
      if (!rows.length) return;
      const tasks: MailTask[] = rows.map((r) => ({ id: r.id, humanId: r.humanId, title: r.title, description: r.description, status: r.status, client: r.client?.name ?? null, due: r.dueDate }));
      const body = cleanBody(mail.body);
      out.read++;
      const res = await ai.messages.create({
        model: MODEL, max_tokens: 1500,
        system: [{ type: 'text', text: TASK_MAIL_SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: [REPORT_MOVES], tool_choice: { type: 'tool', name: REPORT_MOVES.name },
        messages: [{ role: 'user', content: taskMailPrompt({ subject: mail.subject, fromName: sender.name ?? mail.fromName, to: mail.to, cc: mail.cc, at: mail.at, body }, tasks) }],
      });
      const use = res.content.find((b) => b.type === 'tool_use');
      const moves = acceptMoves(use && 'input' in use ? use.input : null, tasks, `${mail.subject} ${body}`);
      for (const m of moves) {
        const row = rows.find((r) => r.id === m.taskId)!;
        // the task may have moved since it was read
        const now = await prisma.task.findUnique({ where: { id: m.taskId }, select: { status: true } });
        if (!now || now.status !== row.status) continue;
        await prisma.task.update({ where: { id: m.taskId }, data: { status: m.status as never } });
        await createTaskHistory({
          taskId: m.taskId, actorId: sender.id, action: 'STATUS_CHANGED', fieldName: 'status',
          oldValue: STATUS_WORDS[row.status as TaskStatus] ?? row.status, newValue: STATUS_WORDS[m.status], oldRawValue: row.status, newRawValue: m.status,
          metadata: { source: 'MAIL', mailId: mail.id, subject: mail.subject },
        }, prisma);
        const note = moveNote(m, row.status, mail);
        await prisma.comment.create({ data: { taskId: m.taskId, authorId: sender.id, body: doc(note), bodyText: note } });
        if (row.assigneeId && row.assigneeId !== sender.id) {
          await createNotification(row.assigneeId, m.status === 'DONE' ? 'TASK_DONE' : 'SYSTEM', `${row.humanId} moved to ${STATUS_WORDS[m.status]} from a mail`, row.title, `/tasks?task=${row.id}`);
        }
        out.moved++; out.moves.push({ humanId: row.humanId, to: m.status, subject: mail.subject });
      }
  }
}
