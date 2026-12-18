/**
 * Reads the mails copied to info@ and, for each mail the team sent (rules and prompt in taskMail.ts):
 * - moves the sender's own open tasks forward when the mail shows the work happened (comment quoting the mail, history
 *   line, bell note for the assignee when someone else's mail moved it);
 * - creates new tasks for work the mail asks for, for the brand and team member it names (quoting the mail);
 * Proposals are captured separately, by scanProposals below (no model needed).
 * Each mail is read once (its Gmail id is remembered).
 */
import { saveWins } from '@/lib/winCaptureServer';
import { dueFor } from '@/lib/taskTimelineServer';
import { finishStamp } from '@/lib/taskFinish';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { isPortalMail, cleanBody, CASE_MAILBOX } from '@/lib/caseMail';
import { getMessage, getThreadHeaders, listMessages, loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { generateHumanId } from '@/lib/taskIds';
import { captureProposal } from '@/lib/finance/leadCaptureServer';
import { proposalInMail } from '@/lib/finance/leadCapture';
import { keepLeadAnswer, keepLeadReply, mailLeads } from '@/lib/finance/leadReplies';
import { mailOutOfScope } from '@/lib/teamScope';
import { brandOfMail, noReplyNeeded, replyOwner, threadLink, threadOf } from '@/lib/taskTalk';
import { progressFromTalk, talkContext, type TalkContext } from '@/lib/taskTalkSync';
import { loadMailLogTabs } from '@/lib/commandCentreDrive';
import { acceptMoves, acceptNewTasks, moveNote, REPORT_MOVES, STATUS_WORDS, TASK_MAIL_QUERY, TASK_MAIL_SYSTEM, taskMailPrompt, type MailTask, type TaskStatus } from '@/lib/taskMail';

/** Not deleted: some records store deletedAt as null, others leave it out. */
const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };

/** Matching a mail to tasks is a short read: a mid-size model is plenty. TASK_MAIL_MODEL overrides it. */
const MODEL = process.env.TASK_MAIL_MODEL || 'claude-sonnet-5-5';
const OPEN = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'];
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export interface TaskScanResult {
  scanned: number; read: number; moved: number; moves: { humanId: string; to: string; subject: string }[];
  created: number; newTasks: { humanId: string; title: string; subject: string }[]; errors?: number; skipped?: string;
  replyTasks: { humanId: string; owner: string; subject: string }[]; replied: { humanId: string; by: string }[]; wins: { brand: string; title: string }[];
}

/** Team members who write from personal addresses (as in the n8n Mail Log workflow): never a brand. */
const TEAM_OUTSIDE = ['mohdafaq115@gmail.com', 'mohd.fahimforkgn9859@gmail.com'];
const TEAM_DOMAIN = '@backboneindia.com';
const isTeamAddress = (a: string) => a.endsWith(TEAM_DOMAIN) || TEAM_OUTSIDE.includes(a);
const addrs = (s: string) => (s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());
type Mail = Awaited<ReturnType<typeof getMessage>>;

export async function scanTaskMail(days = 2, budgetMs = 50_000): Promise<TaskScanResult> {
  const out: TaskScanResult = { scanned: 0, read: 0, moved: 0, moves: [], created: 0, newTasks: [], replyTasks: [], replied: [], wins: [] };
  if (!process.env.ANTHROPIC_API_KEY) return { ...out, skipped: 'no ANTHROPIC_API_KEY' };
  const t0 = Date.now();
  const st = await loadCaseMail();
  const seen = new Set(st.taskMailSeen ?? []);
  const fresh: string[] = [];
  // Who can own a new task, the brands it can be for and how to tell a brand's mail: read once per run.
  let brandMap: Record<string, unknown>[] = [];
  try { brandMap = (await loadMailLogTabs(['Brand map']))['Brand map'] ?? []; } catch (e) { console.error('brand map', (e as Error).message); }
  const ctx: TalkContext = await talkContext(brandMap);
  const { team, clients, internal, ai } = ctx;
  const leads = await mailLeads();

  // New mails first, then read oldest first: a brand's mail makes its Reply task before the team's answer closes it.
  const mails: Mail[] = [];
  let token: string | undefined;
  outer: do {
    const page = await listMessages(TASK_MAIL_QUERY(days), token);
    for (const id of page.ids) {
      if (Date.now() - t0 > budgetMs * 0.4) break outer;
      out.scanned++;
      if (seen.has(id)) continue;
      try { mails.push(await getMessage(id)); } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('task mail', id, (e as Error).message); }
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs * 0.4);
  mails.sort((a, b) => +a.at - +b.at);
  for (const mail of mails) {
    if (Date.now() - t0 > budgetMs) break;
    try { await readOne(mail); } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('task mail', mail.id, (e as Error).message); continue; }
    fresh.push(mail.id); seen.add(mail.id);
  }

  await saveCaseMail({ taskMailSeen: [...fresh.reverse(), ...(st.taskMailSeen ?? [])].slice(0, 1000), lastTaskScan: { at: new Date().toISOString(), scanned: out.scanned, moved: out.moved, created: out.created, replyTasks: out.replyTasks.length, replied: out.replied.length } });
  return out;

  async function readOne(mail: Mail) {
      if (isPortalMail(mail.body) || mailOutOfScope(mail)) return;
      const sender = await prisma.user.findFirst({ where: { email: { equals: mail.fromEmail, mode: 'insensitive' }, isActive: true }, select: { id: true, name: true } });
      if (!sender) {
        if (isTeamAddress(mail.fromEmail)) return;
        // A prospect's answer goes on its lead (the Dashboard then shows it to Vineeth); a brand's mail to the brand.
        if (!noReplyNeeded(mail.fromEmail, mail.subject) && !brandOfMail(mail, ctx.rules) && await keepLeadReply(mail, cleanBody(mail.body), leads)) return;
        await fromBrand(mail);
        return;
      }
      await closeReplies(mail, sender);
      await keepLeadAnswer(mail, sender.id, leads);

      const rows = await prisma.task.findMany({
        where: {
          ...LIVE, status: { in: OPEN as never[] }, createdAt: { lte: mail.at },
          OR: [{ assigneeId: sender.id }, { participants: { some: { userId: sender.id } } }],
        },
        select: { id: true, humanId: true, title: true, description: true, status: true, dueDate: true, assigneeId: true, assignMode: true, client: { select: { name: true } } },
        take: 60, orderBy: { dueDate: 'asc' },
      }).then((all) => all.filter((r) => r.assignMode !== 'TOGETHER' && r.assignMode !== 'OFFER')); // shared tasks move by their parts
      const tasks: MailTask[] = rows.map((r) => ({ id: r.id, humanId: r.humanId, title: r.title, description: r.description, status: r.status, client: r.client?.name ?? null, due: r.dueDate }));
      const body = cleanBody(mail.body);
      out.read++;
      const res = await ai.messages.create({
        model: MODEL, max_tokens: 8000, output_config: { effort: 'low' },
        system: [{ type: 'text', text: TASK_MAIL_SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: [REPORT_MOVES], tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content: taskMailPrompt({ subject: mail.subject, fromName: sender.name ?? mail.fromName, to: mail.to, cc: mail.cc, at: mail.at, body, files: mail.files }, tasks, { team: team.map((p) => ({ name: p.name ?? p.email, email: p.email })), brands: clients.map((c) => c.name), corrections: ctx.corrections }) }],
      });
      const use = res.content.find((b) => b.type === 'tool_use');
      const moves = acceptMoves(use && 'input' in use ? use.input : null, tasks, `${mail.subject} ${body}`);
      for (const m of moves) {
        const row = rows.find((r) => r.id === m.taskId)!;
        // the task may have moved since it was read
        const now = await prisma.task.findUnique({ where: { id: m.taskId }, select: { status: true } });
        if (!now || now.status !== row.status) continue;
        await prisma.task.update({ where: { id: m.taskId }, data: { status: m.status as never, ...finishStamp(row.status, m.status, sender.id) } });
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
      out.wins.push(...await saveWins(input, { team, clients, text: `${mail.subject} ${body}`, at: mail.at, clientId: brandOfMail(mail, ctx.rules)?.clientId ?? null, byId: sender.id, source: 'MAIL', ref: `mail:${mail.id}`, place: `the mail "${mail.subject}" from ${sender.name ?? mail.fromName}` }));
      const owners = [...new Set(((input as { new_tasks?: { owner?: string }[] })?.new_tasks ?? []).map((t) => String(t.owner ?? '').toLowerCase()))];
      const ownerIds = team.filter((p) => owners.includes(p.email.toLowerCase())).map((p) => p.id);
      const open = ownerIds.length ? await prisma.task.findMany({ where: { ...LIVE, status: { in: OPEN as never[] }, assigneeId: { in: ownerIds } }, select: { assigneeId: true, title: true }, take: 500 }) : [];
      const openTitles = new Map<string, string[]>();
      for (const t of open) if (t.assigneeId) openTitles.set(t.assigneeId, [...(openTitles.get(t.assigneeId) ?? []), t.title]);
      const news = acceptNewTasks(input, { team, brands: clients.map((c) => c.name), mailText: `${mail.subject} ${body}`, openTitles });
      for (const n of news) {
        const client = (n.brand && clients.find((c) => c.name === n.brand)) || internal;
        if (!client) continue;
        const due = n.due ?? await dueFor(n.title);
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

  /** A team member answered the brand in this thread: its Reply task is done. */
  async function closeReplies(mail: Mail, sender: { id: string; name: string | null }) {
    if (!mail.threadId || ![...addrs(mail.to), ...addrs(mail.cc)].some((a) => !isTeamAddress(a))) return;
    const open = await prisma.task.findMany({ where: { ...LIVE, status: { in: OPEN as never[] }, title: { startsWith: 'Reply:' }, description: { contains: `#all/${mail.threadId}` } }, select: { id: true, humanId: true, title: true, status: true, assigneeId: true } });
    for (const t of open) {
      await prisma.task.update({ where: { id: t.id }, data: { status: 'DONE', ...finishStamp(t.status, 'DONE', sender.id) } });
      await createTaskHistory({ taskId: t.id, actorId: sender.id, action: 'STATUS_CHANGED', fieldName: 'status', oldValue: STATUS_WORDS[t.status as TaskStatus] ?? t.status, newValue: STATUS_WORDS.DONE, oldRawValue: t.status, newRawValue: 'DONE', metadata: { source: 'MAIL', mailId: mail.id, subject: mail.subject } }, prisma);
      const note = `Marked Done by Desk: ${sender.name ?? mail.fromName} replied in the mail thread on ${mail.at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })} ("${mail.subject}"). If more is needed, move it back.`;
      await prisma.comment.create({ data: { taskId: t.id, authorId: sender.id, body: doc(note), bodyText: note } });
      if (t.assigneeId && t.assigneeId !== sender.id) await createNotification(t.assigneeId, 'TASK_DONE', `${t.humanId} done: ${sender.name?.split(' ')[0] ?? 'someone'} replied`, t.title, `/tasks?task=${t.id}`);
      out.replied.push({ humanId: t.humanId, by: sender.name ?? mail.fromEmail });
    }
  }

  /**
   * A brand's mail: a Reply task for the team member it is addressed to (one open per thread), and the brand's open
   * tasks move when the mail shows the work happened (an approval, a confirmation).
   */
  async function fromBrand(mail: Mail) {
    const rule = brandOfMail(mail, ctx.rules);
    if (!rule) return;
    const body = cleanBody(mail.body);
    if (mail.threadId && !noReplyNeeded(mail.fromEmail, mail.subject)) {
      const already = await prisma.task.findFirst({ where: { ...LIVE, status: { in: OPEN as never[] }, description: { contains: `#all/${mail.threadId}` } }, select: { id: true } });
      const owner = already ? null : replyOwner({ to: mail.to, body }, team, rule.kamId, CASE_MAILBOX);
      if (owner) {
        const subject = mail.subject.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '') || '(no subject)';
        const title = `Reply: ${subject}`.slice(0, 200);
        const when = mail.at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
        const description = `From email (${CASE_MAILBOX})\nBrand: ${rule.name}\nFrom: ${mail.fromName} <${mail.fromEmail}>\nReceived: ${when}\n\n${body.replace(/\s+/g, ' ').slice(0, 400)}\n\nOpen the mail: ${threadLink(CASE_MAILBOX, mail.threadId)}\n\nMade by Desk for the person the mail is addressed to. It is marked Done when someone on the team replies in the thread.`;
        const reporterId = rule.kamId && team.some((p) => p.id === rule.kamId) ? rule.kamId : owner;
        let task: { id: string; humanId: string } | undefined;
        for (let attempt = 1; attempt <= 5 && !task; attempt++) {
          try {
            task = await prisma.task.create({
              data: { humanId: await generateHumanId(null), title, description, status: 'TO_DO', priority: 'P2', clientId: rule.clientId, assigneeId: owner, reporterId, dueDate: await dueFor(title), estimatedMinutes: 15, itemType: 'TASK' },
              select: { id: true, humanId: true },
            });
          } catch (e) {
            if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
          }
        }
        if (task) {
          await createTaskHistory({ taskId: task.id, actorId: reporterId, action: 'TASK_CREATED', metadata: { title, itemType: 'TASK', source: 'MAIL', mailId: mail.id, subject: mail.subject } }, prisma);
          await createNotification(owner, 'TASK_ASSIGNED', `${rule.name} mailed you: reply needed`, title, `/tasks?task=${task.id}`);
          out.replyTasks.push({ humanId: task.humanId, owner: team.find((p) => p.id === owner)?.name ?? owner, subject: mail.subject });
        }
      }
    }
    // The brand's word can finish work (an approval, "received, thanks"): moves only, no new tasks.
    out.read++;
    const p = await progressFromTalk(ctx, {
      source: 'MAIL', where: `A mail ${rule.name} sent to the team (subject "${mail.subject}")`, place: `${rule.name}'s mail "${mail.subject}"`,
      lines: [{ at: mail.at, name: mail.fromName, userId: null, team: false, text: `${mail.subject}\n${body.slice(0, 5000)}` }], clientId: rule.clientId, ref: `mail:${mail.id}`, newTasks: false,
    });
    out.wins.push(...p.wins);
    out.moved += p.moved; out.moves.push(...p.moves.map((m) => ({ humanId: m.humanId, to: m.to, subject: mail.subject })));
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
        const file = mail.files.find((f) => /proposal/i.test(f));
        const r = await captureProposal({
          channel: prop.channel, messageId: mail.id, subject: mail.subject, toEmail: prop.toEmail, toName: prop.toName,
          deck: file ? { name: file, url: threadLink(CASE_MAILBOX, mail.threadId), at: mail.at } : null,
        });
        out.captured.push({ result: r.result, subject: mail.subject, ...('stage' in r ? { stage: r.stage } : {}) });
      } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('proposal mail', id, (e as Error).message); }
    }
    token = page.next ?? undefined;
  } while (token && Date.now() - t0 < budgetMs);
  return out;
}

export interface ReplyTidyResult { checked: number; done: { humanId: string; by: string }[]; reassigned: { humanId: string; to: string }[]; errors?: number }

/**
 * Tidies the open "Reply:" tasks made before Desk took them over (the n8n job gave them all to the brand's KAM, or
 * to the admin when the brand had none): a thread the team already answered is marked Done, and a task still
 * waiting goes to the team member the brand's last mail is addressed to. Only untouched (To Do) tasks are moved.
 */
export async function tidyReplyTasks(budgetMs = 50_000): Promise<ReplyTidyResult> {
  const out: ReplyTidyResult = { checked: 0, done: [], reassigned: [] };
  const t0 = Date.now();
  let brandMap: Record<string, unknown>[] = [];
  try { brandMap = (await loadMailLogTabs(['Brand map']))['Brand map'] ?? []; } catch { /* Desk's own brand data is enough */ }
  const ctx = await talkContext(brandMap);
  const tasks = await prisma.task.findMany({
    where: { ...LIVE, status: 'TO_DO', title: { startsWith: 'Reply:' }, description: { contains: '#all/' } },
    select: { id: true, humanId: true, title: true, description: true, assigneeId: true, reporterId: true, clientId: true }, take: 200,
  });
  for (const t of tasks) {
    if (Date.now() - t0 > budgetMs) break;
    const threadId = threadOf(t.description);
    if (!threadId) continue;
    out.checked++;
    try {
      const msgs = await getThreadHeaders(threadId);
      const lastBrand = [...msgs].reverse().find((m) => !isTeamAddress(m.fromEmail));
      if (lastBrand && mailOutOfScope(lastBrand)) continue; // not Desk's business: leave the task as it is
      const answer = lastBrand && [...msgs].reverse().find((m) => m.at > lastBrand.at && isTeamAddress(m.fromEmail) && [...addrs(m.to), ...addrs(m.cc)].some((a) => !isTeamAddress(a)));
      if (answer) {
        const by = ctx.team.find((p) => p.email.toLowerCase() === answer.fromEmail);
        const actorId = by?.id ?? t.assigneeId ?? t.reporterId;
        await prisma.task.update({ where: { id: t.id }, data: { status: 'DONE', ...finishStamp('TO_DO', 'DONE', actorId) } });
        await createTaskHistory({ taskId: t.id, actorId, action: 'STATUS_CHANGED', fieldName: 'status', oldValue: STATUS_WORDS.TO_DO, newValue: STATUS_WORDS.DONE, oldRawValue: 'TO_DO', newRawValue: 'DONE', metadata: { source: 'MAIL', mailId: answer.id, subject: answer.subject } }, prisma);
        const note = `Marked Done by Desk: ${by?.name ?? answer.fromEmail} already replied in the mail thread on ${answer.at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}. If more is needed, move it back.`;
        await prisma.comment.create({ data: { taskId: t.id, authorId: actorId, body: doc(note), bodyText: note } });
        out.done.push({ humanId: t.humanId, by: by?.name ?? answer.fromEmail });
        continue;
      }
      if (!lastBrand) continue;
      const rule = ctx.rules.find((r) => r.clientId === t.clientId);
      const owner = replyOwner({ to: lastBrand.to, body: lastBrand.snippet }, ctx.team, rule?.kamId ?? null, CASE_MAILBOX);
      if (!owner || owner === t.assigneeId) continue;
      const before = ctx.team.find((p) => p.id === t.assigneeId)?.name ?? 'Unassigned', after = ctx.team.find((p) => p.id === owner)?.name ?? owner;
      await prisma.task.update({ where: { id: t.id }, data: { assigneeId: owner } });
      await createTaskHistory({ taskId: t.id, actorId: t.reporterId, action: 'ASSIGNEE_CHANGED', fieldName: 'assignee', oldValue: before, newValue: after, oldRawValue: t.assigneeId ?? '', newRawValue: owner, metadata: { source: 'MAIL', reason: 'addressee' } }, prisma);
      const note = `Given to ${after} by Desk: the brand's mail is addressed to them. If someone else should answer, change the assignee.`;
      await prisma.comment.create({ data: { taskId: t.id, authorId: t.reporterId, body: doc(note), bodyText: note } });
      await createNotification(owner, 'TASK_ASSIGNED', 'A brand mail is waiting on your reply', t.title, `/tasks?task=${t.id}`);
      out.reassigned.push({ humanId: t.humanId, to: after });
    } catch (e) { out.errors = (out.errors ?? 0) + 1; console.error('reply tidy', t.humanId, (e as Error).message); }
  }
  return out;
}
