/**
 * Moves tasks forward, and makes new ones, from what the team says outside mail:
 * - WhatsApp brand groups: the WhatsApp log tab of the n8n Mail Log sheet (read with the Command Centre robot);
 * - Desk chat: every chat's messages since the last run.
 * Each run reads only what came in since the last one. Rules and prompt: taskTalk.ts; checks: taskMail.ts.
 * Also used for mails a brand sends to info@ (taskMailSync.ts): those can move the brand's tasks.
 */
import { correctionLine } from '@/lib/teamScope';
import { saveWins } from '@/lib/winCaptureServer';
import { dueFor } from '@/lib/taskTimelineServer';
import { finishStamp } from '@/lib/taskFinish';
import Anthropic from '@anthropic-ai/sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createTaskHistory } from '@/lib/taskHistory';
import { createNotification } from '@/lib/notifications';
import { generateHumanId } from '@/lib/taskIds';
import { loadMailLogTabs } from '@/lib/commandCentreDrive';
import { loadCaseMail, saveCaseMail } from '@/lib/google/gmail';
import { acceptMoves, acceptNewTasks, REPORT_MOVES, STATUS_WORDS, type MailTask, type TaskStatus } from '@/lib/taskMail';
import { TALK_SYSTEM, chunk, domainOf, lineOf, lineText, matchTeamName, nameMentions, talkPrompt, waId, websiteDomain, type BrandRule, type TalkLine, type TeamPerson } from '@/lib/taskTalk';

/** Not deleted: some records store deletedAt as null, others leave it out. */
const LIVE = { AND: [{ OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }] };

const MODEL = process.env.TASK_MAIL_MODEL || 'claude-sonnet-5-5';
const OPEN = ['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW'];
const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const list = (v: unknown) => String(v ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

export interface TalkContext {
  team: TeamPerson[];
  clients: { id: string; name: string; accountLeadId: string | null }[];
  internal: { id: string; name: string } | null;
  rules: BrandRule[];
  ai: Anthropic;
  /** Owners the team corrected on tasks Desk made: examples the readers follow (teamScope.ts). */
  corrections: string[];
}

/** Team, brands and the brand rules (Desk's brand contacts plus the Brand map tab, when given). */
/**
 * Tasks Desk made (from a mail, a chat or a meeting) whose owner a person then changed: the newest change per task,
 * last 90 days, at most 30. Desk's own moves (metadata.source set) are not lessons.
 */
async function ownerCorrections(team: TeamPerson[]): Promise<string[]> {
  const rows = await prisma.taskHistory.findMany({
    where: { action: 'ASSIGNEE_CHANGED', createdAt: { gte: new Date(Date.now() - 90 * DAY) } },
    orderBy: { createdAt: 'desc' }, take: 400,
    select: { taskId: true, metadata: true, oldRawValue: true, newRawValue: true, task: { select: { title: true, description: true, deletedAt: true, client: { select: { name: true } } } } },
  });
  const name = (id: string | null) => team.find((p) => p.id === id)?.name ?? null;
  const seen = new Set<string>(), out: string[] = [];
  for (const r of rows) {
    const m = (r.metadata ?? {}) as { source?: string };
    if (m.source || seen.has(r.taskId) || r.task.deletedAt) continue;
    if (!/Made by Desk|Action point from the meeting|From email \(/.test(r.task.description ?? '')) continue;
    const from = name(r.oldRawValue), to = name(r.newRawValue);
    if (!from || !to || from === to) continue;
    seen.add(r.taskId);
    out.push(correctionLine(r.task.title, r.task.client?.name ?? null, from, to));
    if (out.length >= 30) break;
  }
  return out;
}

export async function talkContext(brandMap: Record<string, unknown>[] = []): Promise<TalkContext> {
  const [team, clients, contacts] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, email: true } }),
    prisma.client.findMany({ select: { id: true, name: true, accountLeadId: true, contactEmail: true, website: true } }),
    prisma.clientContact.findMany({ where: { email: { not: null } }, select: { clientId: true, email: true } }),
  ]);
  const internal = clients.find((c) => /backbone\s*internal/i.test(c.name)) ?? clients.find((c) => /^backbone/i.test(c.name)) ?? null;
  const rules = new Map<string, BrandRule>();
  for (const c of clients) {
    if (internal && c.id === internal.id) continue;
    const domains = [domainOf(c.contactEmail), websiteDomain(c.website), ...contacts.filter((x) => x.clientId === c.id).map((x) => domainOf(x.email))].filter((d): d is string => !!d && !d.endsWith('backboneindia.com'));
    rules.set(c.id, { clientId: c.id, name: c.name, domains: [...new Set(domains)], words: [c.name.toLowerCase()], kamId: c.accountLeadId });
  }
  for (const r of brandMap) {
    const id = String(r['Portal client ID'] ?? '').trim();
    const rule = id ? rules.get(id) : [...rules.values()].find((x) => x.name.toLowerCase() === String(r['Brand'] ?? '').trim().toLowerCase());
    if (!rule) continue;
    rule.domains = [...new Set([...rule.domains, ...list(r['Client email domains (comma separated)'])])];
    rule.words = [...new Set([...rule.words, ...list(r['Match words (comma separated)']), String(r['Brand'] ?? '').trim().toLowerCase()].filter(Boolean))];
    const kam = String(r['KAM portal user ID'] ?? '').trim();
    if (!rule.kamId && kam) rule.kamId = kam;
  }
  const workspace = process.env.BEEBI_WORKSPACE_ID;
  const ai = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
  const corrections = await ownerCorrections(team);
  return { team, clients, internal, rules: [...rules.values()], ai, corrections };
}

/** The open tasks a conversation may move: those of the team members in it, and the brand's own. */
async function tasksFor(userIds: string[], clientId: string | null, opts: { skipReply?: boolean } = {}) {
  const or: Prisma.TaskWhereInput[] = [];
  if (userIds.length) or.push({ assigneeId: { in: userIds } }, { participants: { some: { userId: { in: userIds } } } });
  if (clientId) or.push({ clientId });
  if (!or.length) return [];
  const rows = await prisma.task.findMany({
    where: { ...LIVE, status: { in: OPEN as never[] }, OR: or },
    select: { id: true, humanId: true, title: true, description: true, status: true, dueDate: true, assigneeId: true, reporterId: true, assignMode: true, clientId: true, client: { select: { name: true } } },
    take: 80, orderBy: { dueDate: 'asc' },
  });
  return rows.filter((r) => r.assignMode !== 'TOGETHER' && r.assignMode !== 'OFFER' && !(opts.skipReply && r.title.startsWith('Reply:'))).slice(0, 60);
}

/** proposed: what the model reported before the checks; noAnswer: it did not answer through the tool. */
export interface Progress { proposed: number; noAnswer: number; moved: number; created: number; moves: { humanId: string; to: string }[]; newTasks: { humanId: string; title: string }[]; wins: { brand: string; title: string }[] }

/**
 * Asks the model about one stretch of conversation and writes what passes the checks: moves (comment quoting the
 * line, history, a bell for the owner) and new tasks. `where` names the place for the model and for the notes.
 */
export async function progressFromTalk(ctx: TalkContext, a: {
  source: 'WHATSAPP' | 'CHAT' | 'MAIL'; where: string; place: string; lines: TalkLine[]; clientId: string | null; ref: string; newTasks?: boolean;
}): Promise<Progress> {
  const out: Progress = { proposed: 0, noAnswer: 0, moved: 0, created: 0, moves: [], newTasks: [], wins: [] };
  const speakers = [...new Set(a.lines.flatMap((l) => [l.userId, ...(l.mentions ?? [])]).filter((x): x is string => !!x))];
  const rows = await tasksFor(speakers, a.clientId, { skipReply: true });
  if (!rows.length && !speakers.length && !a.clientId) return out;
  const tasks: MailTask[] = rows.map((r) => ({ id: r.id, humanId: r.humanId, title: r.title, description: r.description, status: r.status, client: r.client?.name ?? null, due: r.dueDate }));
  const brand = a.clientId ? ctx.clients.find((c) => c.id === a.clientId)?.name : null;
  const res = await ctx.ai.messages.create({
    model: MODEL, max_tokens: 8000, output_config: { effort: 'low' },
    system: [{ type: 'text', text: TALK_SYSTEM, cache_control: { type: 'ephemeral' } }],
    tools: [REPORT_MOVES], tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: talkPrompt(`${a.where}${brand ? ` (brand: ${brand})` : ''}`, a.lines, tasks, { team: ctx.team.map((p) => ({ name: p.name ?? p.email, email: p.email })), brands: ctx.clients.map((c) => c.name), corrections: ctx.corrections }) }],
  });
  const use = res.content.find((b) => b.type === 'tool_use');
  const input = use && 'input' in use ? use.input : null;
  if (!input) { out.noAnswer++; console.error('talk: no answer through the tool', a.ref, res.stop_reason); return out; }
  const said = input as { moves?: unknown[]; new_tasks?: unknown[] };
  out.proposed = (Array.isArray(said.moves) ? said.moves.length : 0) + (Array.isArray(said.new_tasks) ? said.new_tasks.length : 0);
  const text = a.lines.map((l) => l.text).join('\n');

  for (const m of acceptMoves(input, tasks, text)) {
    const row = rows.find((r) => r.id === m.taskId)!;
    const now = await prisma.task.findUnique({ where: { id: m.taskId }, select: { status: true } });
    if (!now || now.status !== row.status) continue;
    const line = lineOf(m.evidence, a.lines);
    const actorId = line?.userId ?? row.assigneeId ?? row.reporterId;
    await prisma.task.update({ where: { id: m.taskId }, data: { status: m.status as never, ...finishStamp(row.status, m.status, actorId) } });
    await createTaskHistory({
      taskId: m.taskId, actorId, action: 'STATUS_CHANGED', fieldName: 'status',
      oldValue: STATUS_WORDS[row.status as TaskStatus] ?? row.status, newValue: STATUS_WORDS[m.status], oldRawValue: row.status, newRawValue: m.status,
      metadata: { source: a.source, ref: a.ref, place: a.place },
    }, prisma);
    const who = line ? `${line.name} ` : '';
    const note = `Moved from ${STATUS_WORDS[row.status as TaskStatus] ?? row.status} to ${STATUS_WORDS[m.status]} by Desk, from ${who}in ${a.place}: "${m.evidence}". If this is wrong, move it back.`;
    await prisma.comment.create({ data: { taskId: m.taskId, authorId: actorId, body: doc(note), bodyText: note } });
    if (row.assigneeId && row.assigneeId !== line?.userId) {
      await createNotification(row.assigneeId, m.status === 'DONE' ? 'TASK_DONE' : 'SYSTEM', `${row.humanId} moved to ${STATUS_WORDS[m.status]} from ${a.source === 'WHATSAPP' ? 'WhatsApp' : a.source === 'CHAT' ? 'Desk chat' : 'a mail'}`, row.title, `/tasks?task=${row.id}`);
    }
    out.moved++; out.moves.push({ humanId: row.humanId, to: m.status });
  }

  out.wins = await saveWins(input, { team: ctx.team, clients: ctx.clients, text, at: a.lines[a.lines.length - 1]?.at ?? new Date(), clientId: a.clientId, byId: null, source: a.source, ref: a.ref, place: a.place });
  if (a.newTasks === false) return out;
  const owners = [...new Set(((input as { new_tasks?: { owner?: string }[] })?.new_tasks ?? []).map((t) => String(t.owner ?? '').toLowerCase()))];
  const ownerIds = ctx.team.filter((p) => owners.includes(p.email.toLowerCase())).map((p) => p.id);
  const open = ownerIds.length ? await prisma.task.findMany({ where: { ...LIVE, status: { in: OPEN as never[] }, assigneeId: { in: ownerIds } }, select: { assigneeId: true, title: true }, take: 500 }) : [];
  const openTitles = new Map<string, string[]>();
  for (const t of open) if (t.assigneeId) openTitles.set(t.assigneeId, [...(openTitles.get(t.assigneeId) ?? []), t.title]);
  for (const n of acceptNewTasks(input, { team: ctx.team, brands: ctx.clients.map((c) => c.name), mailText: text, openTitles })) {
    const client = (n.brand && ctx.clients.find((c) => c.name === n.brand)) || (a.clientId && ctx.clients.find((c) => c.id === a.clientId)) || ctx.internal;
    if (!client) continue;
    const line = lineOf(n.evidence, a.lines);
    const reporterId = line?.userId ?? n.ownerId;
    const due = n.due ?? await dueFor(n.title);
    const description = [n.details, `From ${line ? `${line.name} ` : ''}in ${a.place}:`, `"${n.evidence}"`, 'Made by Desk from the conversation. If it is not needed, delete it.'].filter(Boolean).join('\n\n');
    let task: { id: string; humanId: string } | undefined;
    for (let attempt = 1; attempt <= 5 && !task; attempt++) {
      try {
        task = await prisma.task.create({
          data: { humanId: await generateHumanId(null), title: n.title, description, status: 'TO_DO', priority: 'P2', clientId: client.id, assigneeId: n.ownerId, reporterId, dueDate: due, estimatedMinutes: 30, itemType: 'TASK' },
          select: { id: true, humanId: true },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt === 5) throw e;
      }
    }
    if (!task) continue;
    await createTaskHistory({ taskId: task.id, actorId: reporterId, action: 'TASK_CREATED', metadata: { title: n.title, itemType: 'TASK', source: a.source, ref: a.ref, place: a.place } }, prisma);
    if (n.ownerId !== line?.userId) await createNotification(n.ownerId, 'TASK_ASSIGNED', `New task from ${a.source === 'WHATSAPP' ? 'WhatsApp' : a.source === 'CHAT' ? 'Desk chat' : 'a mail'}${client.id !== ctx.internal?.id ? ` · ${client.name}` : ''}`, n.title, `/tasks?task=${task.id}`);
    out.created++; out.newTasks.push({ humanId: task.humanId, title: n.title });
  }
  return out;
}

const DAY = 86_400_000;
const CHUNK = 40;

export interface TalkScanResult { whatsapp: { messages: number; chunks: number; error?: string }; chat: { messages: number; chunks: number }; proposed: number; noAnswer: number; moved: number; created: number; moves: Progress['moves']; newTasks: Progress['newTasks']; wins: Progress['wins']; skipped?: string }

/**
 * Reads WhatsApp group messages and Desk chat that came in since the last run (first run: the last day) and lets them
 * move and make tasks. Stops at the time budget; what is left is read next time.
 */
export async function scanTalk(budgetMs = 45_000, opts: { sinceHours?: number } = {}): Promise<TalkScanResult> {
  const out: TalkScanResult = { whatsapp: { messages: 0, chunks: 0 }, chat: { messages: 0, chunks: 0 }, proposed: 0, noAnswer: 0, moved: 0, created: 0, moves: [], newTasks: [], wins: [] };
  if (!process.env.ANTHROPIC_API_KEY) return { ...out, skipped: 'no ANTHROPIC_API_KEY' };
  const t0 = Date.now();
  const st = await loadCaseMail();
  const since = opts.sinceHours ? Date.now() - opts.sinceHours * 3_600_000 : null;
  const add = (p: Progress) => { out.proposed += p.proposed; out.noAnswer += p.noAnswer; out.moved += p.moved; out.created += p.created; out.moves.push(...p.moves); out.newTasks.push(...p.newTasks); out.wins.push(...p.wins); };

  // WhatsApp, from the sheet n8n fills.
  let tabs: Record<string, Record<string, unknown>[]> = {};
  try { tabs = await loadMailLogTabs(['WhatsApp log', 'WhatsApp team', 'Brand map']); }
  catch (e) { out.whatsapp.error = (e as Error).message; }
  const ctx = await talkContext(tabs['Brand map'] ?? []);
  let waCursor = since ?? st.waLastTs ?? Date.now() - DAY;
  if (tabs['WhatsApp log']) {
    const known = new Map<string, string>();
    for (const r of tabs['WhatsApp team'] ?? []) {
      const id = String(r['WhatsApp number or sender ID'] ?? '').trim(), who = matchTeamName(String(r['Name'] ?? ''), ctx.team);
      if (id && who) known.set(waId(id), who);
    }
    // Who each WhatsApp ID is, from every message in the log: mentions carry only the ID.
    const people = new Map<string, { name: string; userId: string | null }>();
    for (const r of tabs['WhatsApp log'] ?? []) {
      const id = waId(String(r['Sender number'] ?? '')), name = String(r['Sender'] ?? '').trim();
      if (!id || !name) continue;
      const userId = known.get(id) ?? (String(r['From us'] ?? '').trim() ? null : matchTeamName(name, ctx.team));
      people.set(id, { name: ctx.team.find((p) => p.id === userId)?.name ?? name, userId });
    }
    for (const [id, userId] of known) if (!people.has(id)) people.set(id, { name: ctx.team.find((p) => p.id === userId)?.name ?? 'Someone', userId });
    const rows = (tabs['WhatsApp log'] ?? [])
      .map((r) => ({ ts: Number(r['Ts'] ?? 0), group: String(r['Group ID'] ?? ''), groupName: String(r['Group'] ?? '') || 'a WhatsApp group', brand: String(r['Brand'] ?? '').trim(), name: String(r['Sender'] ?? '').trim(), number: String(r['Sender number'] ?? '').trim(), fromUs: !!String(r['From us'] ?? '').trim(), text: String(r['Message'] ?? '').trim() }))
      .filter((r) => r.ts > waCursor && r.text && r.group)
      .sort((x, y) => x.ts - y.ts);
    out.whatsapp.messages = rows.length;
    const byGroup = new Map<string, typeof rows>();
    for (const r of rows) byGroup.set(r.group, [...(byGroup.get(r.group) ?? []), r]);
    const chunks = [...byGroup.values()].flatMap((g) => chunk(g, CHUNK)).sort((x, y) => x[0].ts - y[0].ts);
    // Chunks run oldest first; on a stop the cursor goes back to the first chunk not read (a chunk read twice
    // changes nothing more: moves only go forward and new tasks skip titles already open).
    let stopAt: number | null = null;
    for (const c of chunks) {
      if (Date.now() - t0 > budgetMs) { stopAt = c[0].ts; break; }
      const lines: TalkLine[] = c.map((r) => {
        const userId = known.get(waId(r.number)) ?? (r.fromUs ? null : matchTeamName(r.name, ctx.team));
        const person = userId ? ctx.team.find((p) => p.id === userId) : null;
        return { at: new Date(r.ts), name: person?.name ?? (r.fromUs ? 'Backbone (shared number)' : r.name || 'Someone'), userId, team: !!userId || r.fromUs, ...nameMentions(r.text, people) };
      });
      const brandName = c[0].brand.toLowerCase();
      const rule = brandName ? ctx.rules.find((x) => x.name.toLowerCase() === brandName || x.words.includes(brandName)) : null;
      if (lines.some((l) => l.team) || rule) {
        try {
          add(await progressFromTalk(ctx, { source: 'WHATSAPP', where: `WhatsApp group "${c[0].groupName}"`, place: `the WhatsApp group "${c[0].groupName}"`, lines, clientId: rule?.clientId ?? null, ref: `wa:${c[0].group}:${c[c.length - 1].ts}` }));
        } catch (e) { console.error('whatsapp talk', (e as Error).message); stopAt = c[0].ts; break; }
      }
      out.whatsapp.chunks++;
    }
    const doneTo = stopAt !== null ? stopAt - 1 : rows.length ? rows[rows.length - 1].ts : waCursor;
    waCursor = Math.max(waCursor, doneTo);
  }

  // Desk chat.
  let chatCursor = since ? new Date(since) : st.chatLastAt ? new Date(st.chatLastAt) : new Date(Date.now() - DAY);
  if (Date.now() - t0 < budgetMs) {
    const msgs = await prisma.chatMessage.findMany({ where: { ...LIVE, createdAt: { gt: chatCursor } }, orderBy: { createdAt: 'asc' }, take: 600, select: { roomId: true, authorId: true, text: true, createdAt: true } });
    out.chat.messages = msgs.length;
    const rooms = await prisma.chatRoom.findMany({ where: { id: { in: [...new Set(msgs.map((m) => m.roomId))] } }, select: { id: true, kind: true, name: true, clientId: true, memberIds: true } });
    const byRoom = new Map<string, typeof msgs>();
    for (const m of msgs) byRoom.set(m.roomId, [...(byRoom.get(m.roomId) ?? []), m]);
    const chunks = [...byRoom.values()].flatMap((g) => chunk(g, CHUNK)).sort((x, y) => +x[0].createdAt - +y[0].createdAt);
    let stopAt: Date | null = null;
    for (const c of chunks) {
      if (Date.now() - t0 > budgetMs) { stopAt = c[0].createdAt; break; }
      const room = rooms.find((r) => r.id === c[0].roomId);
      if (!room || c.every((m) => m.text.trim().length < 3)) { out.chat.chunks++; continue; }
      const lines: TalkLine[] = c.map((m) => ({ at: m.createdAt, name: ctx.team.find((p) => p.id === m.authorId)?.name ?? 'Someone', userId: ctx.team.some((p) => p.id === m.authorId) ? m.authorId : null, team: true, text: m.text }));
      const names = room.kind === 'DIRECT' ? room.memberIds.map((id) => ctx.team.find((p) => p.id === id)?.name?.split(' ')[0]).filter(Boolean).join(' and ') : null;
      const place = room.kind === 'DIRECT' ? `the Desk chat between ${names}` : `the Desk chat "${room.name ?? 'group'}"`;
      try {
        add(await progressFromTalk(ctx, { source: 'CHAT', where: place.replace(/^the /, 'The '), place, lines, clientId: room.clientId ?? null, ref: `chat:${room.id}:${+c[c.length - 1].createdAt}` }));
      } catch (e) { console.error('chat talk', (e as Error).message); stopAt = c[0].createdAt; break; }
      out.chat.chunks++;
    }
    const lastDone = stopAt ? new Date(+stopAt - 1) : msgs.length ? msgs[msgs.length - 1].createdAt : chatCursor;
    if (lastDone > chatCursor) chatCursor = lastDone;
  }

  await saveCaseMail({ waLastTs: waCursor, chatLastAt: chatCursor.toISOString(), lastTalkScan: { at: new Date().toISOString(), whatsapp: out.whatsapp.messages, chat: out.chat.messages, moved: out.moved, created: out.created } });
  return out;
}

export { lineText };
