/**
 * Reads the mails copied to info@ and, for each mail the team sent (rules and prompt in taskMail.ts):
 * - moves the sender's own open tasks forward when the mail shows the work happened (comment quoting the mail, history
 *   line, bell note for the assignee when someone else's mail moved it);
 * - creates new tasks for work the mail asks for, for the brand and team member it names (quoting the mail);
 * Proposals are captured separately, by scanProposals below (no model needed).
 * Each mail is read once (its Gmail id is remembered).
 */
import Anthropic from '@anthropic-ai/sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isPortalMail, cleanBody, CASE_MAILBOX } from '@/lib/caseMail';
import { getMessage, listMessages, loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { generateHumanId } from '@/lib/taskIds';
import { captureProposal } from '@/lib/finance/leadCaptureServer';
import { proposalInMail } from '@/lib/finance/leadCapture';
import { acceptMoves, acceptNewTasks, moveNote, REPORT_MOVES, STATUS_WORDS, TASK_MAIL_QUERY, TASK_MAIL_SYSTEM, taskMailPrompt, type MailTask, type TaskStatus } from '@/lib/taskMail';

/** Matching a mail to tasks is a short read: a mid-size model is plenty. TASK_MAIL_MODEL overrides it. */
const MODEL = process.env.TASK_MAIL_MODEL || 'claude-sonnet-5-5';
const OPEN = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'];
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export interface TaskScanResult {
  scanned: number; read: number; moved: number; moves: { humanId: string; to: string; subject: string }[];
  created: number; newTasks: { humanId: string; title: string; subject: string }[]; errors?: number; skipped?: string;
}

export async function scanTaskMail(days = 2, budgetMs = 50_000): Promise<TaskScanResult> {
  const out: TaskScanResult = { scanned: 0, read: 0, moved: 0, moves: [], created: 0, newTasks: [] };
  if (!process.env.ANTHROPIC_API_KEY) return { ...out, skipped: 'no ANTHROPIC_API_KEY' };
  const t0 = Date.now();
  const st = await loadCaseMail();
  const seen = new Set(st.taskMailSeen ?? []);
  const fresh: string[] = [];
  const workspace = process.env.BEEBI_WORKSPACE_ID;
  const ai = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
  // Who can own a new task, and the brands it can be for: read once per run.
  const [team, clients] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, email: true } }),
    prisma.client.findMany({ select: { id: true, name: true } }),
  ]);
  const internal = clients.find((c) => /backbone\s*internal/i.test(c.name)) ?? clients.find((c) => /^backbone/i.test(c.name)) ?? null;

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

  await saveCaseMail({ taskMailSeen: [...fresh.reverse(), ...(st.taskMailSeen ?? [])].slice(0, 1000), lastTaskScan: { at: new Date().toISOString(), scanned: out.scanned, moved: out.moved, created: out.created } });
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
      const tasks: MailTask[] = rows.map((r) => ({ id: r.id, humanId: r.humanId, title: r.title, description: r.description, status: r.status, client: r.client?.name ?? null, due: r.dueDate }));
      const body = cleanBody(mail.body);
      out.read++;
      const res = await ai.messages.create({
        model: MODEL, max_tokens: 1500,
        system: [{ type: 'text', text: TASK_MAIL_SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: [REPORT_MOVES], tool_choice: { type: 'tool', name: REPORT_MOVES.name },
        messages: [{ role: 'user', content: taskMailPrompt({ subject: mail.subject, fromName: sender.name ?? mail.fromName, to: mail.to, cc: mail.cc, at: mail.at, body }, tasks, { team: team.map((p) => ({ name: p.name ?? p.email, email: p.email })), brands: clients.map((c) => c.name) }) }],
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

      // New work the mail asks for: a task for the named team member and brand.
      const input = use && 'input' in use ? use.input : null;
      const owners = [...new Set(((input as { new_tasks?: { owner?: string }[] })?.new_tasks ?? []).map((t) => String(t.owner ?? '').toLowerCase()))];
      const ownerIds = team.filter((p) => owners.includes(p.email.toLowerCase())).map((p) => p.id);
      const open = ownerIds.length ? await prisma.task.findMany({ where: { deletedAt: null, status: { in: OPEN as never[] }, assigneeId: { in: ownerIds } }, select: { assigneeId: true, title: true }, take: 500 }) : [];
      const openTitles = new Map<string, string[]>();
      for (const t of open) if (t.assigneeId) openTitles.set(t.assigneeId, [...(openTitles.get(t.assigneeId) ?? []), t.title]);
      const news = acceptNewTasks(input, { team, brands: clients.map((c) => c.name), mailText: `${mail.subject} ${body}`, openTitles });
      for (const n of news) {
        const client = (n.brand && clients.find((c) => c.name === n.brand)) || internal;
        if (!client) continue;
        const due = n.due ?? (() => { const d = new Date(mail.at.getTime() + 3 * 86_400_000); d.setUTCHours(12, 30, 0, 0); return d; })();
        const description = [n.details, `From the mail "${mail.subject}" sent by ${sender.name ?? mail.fromName} on ${mail.at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })} (copied to info@):`, `"${n.evidence}"`, 'Made by Desk from the mail. If it is not needed, delete it.'].filter(Boolean).join('\n\n');
        let task: { id: string; humanId: string } | undefined;
        for (let attempt = 1; attempt <= 5 && !task; attempt++) {
          try {
            task = await prisma.task.create({
              data: {
                humanId: await generateHumanId(null), title: n.title, description, status: 'TO_DO', priority: 'P2',
                clientId: client.id, assigneeId: n.ownerId, reporterId: sender.id, dueDate: due, estimatedMinutes: 30, itemType: 'TASK',
              },
              select: { id: true, humanId: true },
            });
          } catch (e) {
            if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
          }
        }
        if (!task) continue;
        await createTaskHistory({ taskId: task.id, actorId: sender.id, action: 'TASK_CREATED', metadata: { title: n.title, itemType: 'TASK', source: 'MAIL', mailId: mail.id, subject: mail.subject } }, prisma);
        if (n.ownerId !== sender.id) await createNotification(n.ownerId, 'TASK_ASSIGNED', `New task from ${sender.name?.split(' ')[0] ?? 'a'} mail${n.brand ? ` · ${n.brand}` : ''}`, n.title, `/tasks?task=${task.id}`);
        out.created++; out.newTasks.push({ humanId: task.humanId, title: n.title, subject: mail.subject });
      }
  }
}

/** Proposal mails the team copied to info@ (subject or attachment says "proposal"). */
const PROPOSAL_QUERY = (days: number) =>
  `{to:${CASE_MAILBOX} cc:${CASE_MAILBOX} deliveredto:${CASE_MAILBOX}} from:backboneindia.com {subject:proposal filename:proposal} newer_than:${days}d`;

export interface ProposalScanResult { scanned: number; captured: { result: string; subject: string; stage?: string }[]; errors?: number }

/**
 * Proposals sent by the team (info@ in To, CC or BCC) → the sales funnel: the brand's lead moves to Proposal, or a
 * new lead is added. Safe to run often and over a wide window: a mail already captured (its id on the lead) is skipped.
 */
export async function scanProposals(days = 2, budgetMs = 25_000): Promise<ProposalScanResult> {
  const out: ProposalScanResult = { scanned: 0, captured: [] };
  const t0 = Date.now();
  let token: string | undefined;
  outer: do {
    const page = await listMessages(PROPOSAL_QUERY(days), token);
    for (const id of page.ids) {
      if (Date.now() - t0 > budgetMs) break outer;
      out.scanned++;
      try {
        if (await prisma.leadActivity.findFirst({ where: { ref: id }, select: { id: true } })) continue;
        const mail = await getMessage(id);
        const prop = proposalInMail(mail);
        if (!prop) continue;
        const r = await captureProposal({ channel: prop.channel, messageId: mail.id, subject: mail.subject, toEmail: prop.toEmail, toName: prop.toName });
        out.captured.push({ result: r.result, subject: mail.subject, ...('stage' in r ? { stage: r.stage } : {}) });
      } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('proposal mail', id, (e as Error).message); }
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs);
  return out;
}
