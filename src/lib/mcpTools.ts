import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { finishComment, finishLabel, finishSteps, planTaskFinish } from './taskCloseLoop';

// Short form of the Backbone AMS playbook (the full text comes back with each Amazon read).
const PLAYBOOK_HINT = 'Backbone AMS playbook: negate search terms/targets with spend and no order (~10+ clicks, or spend above the '
  + 'account\'s cost per order; never the brand\'s own terms); cut bids where ACOS is above the account\'s target (at most 30% per '
  + 'step); raise bids (up to 30%) on good-ACOS targets with few impressions and harvest converting search terms as exact keywords; '
  + 'raise budgets (at most 50%) on budget-capped campaigns at or below target. Always say which account and currency, and only '
  + 'suggest; change only through amazon_preview_change and, after the person says yes, amazon_apply_change.';

// Wraps the exact same REST endpoints the browser uses, so every business
// rule (transition order, blocked-task checks, dependency-cycle rejection,
// notifications) is enforced identically — this never touches Prisma
// directly. Mirrors mcp-server/src/index.ts (the local stdio server); kept
// as a separate copy since that package has its own dependency tree, but
// the tool set is meant to stay identical between the two.

interface DeskContext {
  baseUrl: string;
  token:   string;
  /** The token's owner, when the caller knows it: decides where finished work lands. */
  user?:   { id: string; role: string };
}

class DeskApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function toolErr(e: unknown) {
  const message = e instanceof DeskApiError ? `[HTTP ${e.status}] ${e.message}` : String(e);
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

interface TaskRef { id: string; humanId: string; title: string; status: string; dependsOn: string[]; [key: string]: unknown }

// Announcements and wiki pages store rich text as Tiptap JSON — this turns
// plain text into a minimal doc (blank lines become paragraph breaks) so an
// LLM caller can just pass a string.
function toTiptapDoc(text: string) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length === 0) paragraphs.push('');
  return {
    type: 'doc',
    content: paragraphs.map((p) => ({
      type:    'paragraph',
      content: p ? [{ type: 'text', text: p }] : [],
    })),
  };
}

// The monthly timeline is a full day-by-day grid per person - far too big to hand an LLM as-is.
// Keep each person's summary and only the days that matter (leave, early/late notices, absences).
interface TimelineCellLite {
  status: string | null;
  leave: { type: string; status: string; reason: string | null } | null;
  notices: { id: string; type: string; expectedTime: string; reason: string }[];
}
interface TimelineLite {
  data: {
    month: string; todayKey: string; days: { dateKey: string }[];
    members: { userId: string; name: string; designation: string | null; attendanceMode: string; summary: unknown; cells: TimelineCellLite[] }[];
  };
}
function compactTimeline(res: TimelineLite, userId?: string) {
  const { month, todayKey, days, members } = res.data;
  return {
    month, today: todayKey,
    members: members.filter((m) => !userId || m.userId === userId).map((m) => ({
      userId: m.userId, name: m.name, designation: m.designation, attendanceMode: m.attendanceMode, summary: m.summary,
      notableDays: m.cells.flatMap((c, i) =>
        c.leave || c.notices.length > 0 || c.status === 'ABSENT'
          ? [{ date: days[i].dateKey, status: c.status, leave: c.leave, notices: c.notices }]
          : []),
    })),
  };
}

export function registerMcpTools(server: McpServer, ctx: DeskContext) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${ctx.baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type':  'application/json',
        'Authorization': `Bearer ${ctx.token}`,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = typeof json.error === 'string' ? json.error : JSON.stringify(json.error ?? res.statusText);
      throw new DeskApiError(res.status, message);
    }
    return json as T;
  }

  const desk = {
    get:   <T>(path: string) => request<T>('GET', path),
    post:  <T>(path: string, body: unknown) => request<T>('POST', path, body),
    patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
    delete: <T>(path: string) => request<T>('DELETE', path),
    put:    <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  };

  // ── Read tools ────────────────────────────────────────────────────────────

  server.tool(
    'list_tasks',
    'List tasks/bugs on the board, with optional filters. Use this to see what work exists before creating or updating anything.',
    {
      status:       z.string().optional().describe('Comma-separated statuses: TO_DO, IN_PROGRESS, INTERNAL_REVIEW, CLIENT_REVIEW, DONE, CLOSED'),
      priority:     z.enum(['P0', 'P1', 'P2', 'P3']).optional(),
      assigneeId:   z.string().optional().describe('User id, or "unassigned"'),
      myTasks:      z.boolean().optional().describe('Only tasks assigned to the token owner'),
      itemType:     z.enum(['TASK', 'BUG']).optional(),
      clientId:     z.string().optional(),
      projectId:    z.string().optional(),
      team:         z.enum(['MARKETING', 'DESIGN', 'DEV', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS']).optional(),
      blocked:      z.boolean().optional().describe('Only tasks currently blocked by an unfinished dependency'),
      search:       z.string().optional().describe('Free-text search on title'),
    },
    async (args) => { try { return ok(await desk.get(`/api/tasks${qs(args)}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'get_task',
    'Get full details of a single task or bug, including dependencies, comments, and history.',
    { id: z.string().describe('Task id (from list_tasks), not the human-readable code like GW-001') },
    async ({ id }) => { try { return ok(await desk.get(`/api/tasks/${id}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_clients',
    'List clients in the agency work-management hierarchy (Client -> Project -> Task).',
    {},
    async () => { try { return ok(await desk.get('/api/clients')); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'create_client',
    'Create a new client (brand) in the Client Directory (Admin only). Only the name is required. Returns the new client with its id, '
    + 'which you can then use for create_task. Check list_clients first so you do not create a duplicate. If Google Drive is connected, '
    + 'the client also gets its own Drive folder.',
    {
      name:          z.string().min(1).max(150),
      industry:      z.string().max(100).optional().describe('e.g. Solar, Real estate, Restaurants'),
      website:       z.string().max(300).optional(),
      contactName:   z.string().max(150).optional(),
      contactEmail:  z.string().max(200).optional(),
      contactPhone:  z.string().max(30).optional(),
      notes:         z.string().max(2000).optional(),
      accountLeadId: z.string().optional().describe('Employee id of the person looking after the client (from list_employees)'),
      status:        z.enum(['ACTIVE', 'INACTIVE']).optional(),
    },
    async (args) => { try { return ok(await desk.post('/api/clients', args)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'add_final_proposal_to_funnel',
    'Add the final proposal (the version actually sent to the brand) to Desk\'s sales funnel (Admin only). Finds the brand\'s deal, or adds '
    + 'the brand, links the proposal file, moves it to Proposal (or the stage given) and sets the deal value to the first year of fixed fees '
    + '(monthly x 12 + one-time). The variable fee and optional add-ons are kept as terms. Use only the fees written in the proposal; never '
    + 'invent one. Ask the person before calling it, and never for a draft with blanks.',
    {
      brand:       z.string().min(1).max(120).describe('Brand name as in the proposal, e.g. "Sennheiser Professional"'),
      fileName:    z.string().min(1).max(200).describe('File name of the proposal as sent'),
      url:         z.string().max(1000).optional().describe('Link to the file (Drive, artifact or mail), if there is one'),
      monthlyInr:  z.number().min(0).describe('Main monthly retainer in rupees for the scope quoted (0 if none)'),
      oneTimeInr:  z.number().min(0).optional().describe('One-time or set-up fees in rupees, added together'),
      variable:    z.string().max(120).optional().describe('Variable fee, e.g. "3% of net sales"'),
      extra:       z.string().max(300).optional().describe('Optional add-ons or other fees, kept as a note, e.g. "Content ₹1,50,000/month, optional"'),
      email:       z.string().max(200).optional().describe('Brand contact email'),
      contactName: z.string().max(120).optional(),
      sentAt:      z.string().optional().describe('When it was sent (ISO date); today if left out'),
      stage:       z.enum(['PROPOSAL', 'NEGOTIATION', 'WON']).optional(),
    },
    async (args) => { try { return ok(await desk.post('/api/finance/leads/final-proposal', args)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'update_client',
    'Change a client\'s details (Admin only): name, industry, website, contact, notes, account lead or status. Only send the fields to change.',
    {
      id:            z.string().describe('Client id (from list_clients)'),
      name:          z.string().min(1).max(150).optional(),
      industry:      z.string().max(100).nullable().optional(),
      website:       z.string().max(300).nullable().optional(),
      contactName:   z.string().max(150).nullable().optional(),
      contactEmail:  z.string().max(200).nullable().optional(),
      contactPhone:  z.string().max(30).nullable().optional(),
      notes:         z.string().max(2000).nullable().optional(),
      accountLeadId: z.string().nullable().optional(),
      status:        z.enum(['ACTIVE', 'INACTIVE']).optional(),
    },
    async ({ id, ...rest }) => { try { return ok(await desk.patch(`/api/clients/${id}`, rest)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'get_client_timeline',
    'What has been done for a client, newest first: tasks created and finished, approvals, reports, projects, calls and notes. Pass `before` (an ISO date from the previous result\'s `next`) for older entries.',
    { id: z.string().describe('Client id (from list_clients)'), before: z.string().optional() },
    async ({ id, before }) => { try { return ok(await desk.get(`/api/clients/${id}/timeline${qs({ before })}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'add_client_note',
    'Write a call, meeting, email, WhatsApp chat or plain note on a client\'s timeline. A call, meeting, email or WhatsApp also updates the client\'s "last contact" date.',
    {
      id:         z.string().describe('Client id (from list_clients)'),
      kind:       z.enum(['NOTE', 'CALL', 'MEETING', 'EMAIL', 'WHATSAPP']),
      body:       z.string().min(2).max(2000),
      occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('yyyy-MM-dd, default today'),
    },
    async ({ id, ...rest }) => { try { return ok(await desk.post(`/api/clients/${id}/notes`, rest)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_projects',
    'List projects, optionally filtered to one client. A project is required when creating a task (use its id as projectId) — call this after list_clients if you don\'t have one.',
    { clientId: z.string().optional() },
    async ({ clientId }) => { try { return ok(await desk.get(`/api/projects${qs({ clientId })}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_employees',
    'List employees, for resolving names to ids when assigning tasks.',
    {},
    async () => { try { return ok(await desk.get('/api/employees/list')); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_announcements',
    'List company announcements from the Workspace feed, pinned first then most recent.',
    { page: z.number().min(1).optional(), limit: z.number().min(1).max(20).optional() },
    async ({ page, limit }) => { try { return ok(await desk.get(`/api/announcements${qs({ page, limit })}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_wiki_articles',
    'List Company Wiki articles, grouped by category.',
    {},
    async () => { try { return ok(await desk.get('/api/wiki')); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_polls',
    'List polls (active and closed), with current vote counts and whether the token owner has voted.',
    {},
    async () => { try { return ok(await desk.get('/api/polls')); } catch (e) { return toolErr(e); } },
  );

  // ── Write tools ───────────────────────────────────────────────────────────

  server.tool(
    'create_task',
    'Create a new task (or bug). Requires a clientId — call list_clients first if you don\'t have one. '
    + 'projectId is optional — call list_projects to scope work to a specific project, or omit it for a client-level task. '
    + 'For bugs (itemType=BUG), severity, stepsToReproduce, expectedBehavior, and actualBehavior are also required.',
    {
      title:               z.string(),
      clientId:            z.string(),
      projectId:           z.string().optional(),
      description:         z.string().optional(),
      priority:            z.enum(['P0', 'P1', 'P2', 'P3']).optional(),
      assigneeId:          z.string().optional(),
      dueDate:             z.string().optional().describe('ISO date string, e.g. 2026-10-01'),
      estimatedHours:      z.number().min(0).default(0),
      estimatedMinutes:    z.number().min(0).max(59).default(0),
      itemType:            z.enum(['TASK', 'BUG']).optional().default('TASK'),
      dependsOn:           z.array(z.string()).optional().describe('Task ids this task depends on'),
      team:                z.enum(['MARKETING', 'DESIGN', 'DEV', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS']).optional(),
      phase:               z.enum(['RESEARCH', 'FORECAST', 'BUILD', 'LAUNCH', 'OPTIMIZE']).optional(),
      isGate:              z.boolean().optional(),
      isPrivate:           z.boolean().optional().describe('If true, only the assignee, reporter, and Admins can see this task'),
      assignMode:          z.enum(['SINGLE', 'TOGETHER', 'OFFER']).optional().describe('SINGLE (default): one assignee. TOGETHER: several people each own a part and the task only moves to review when all are done. OFFER: offered to several people, the first to accept takes it.'),
      people:              z.array(z.object({ userId: z.string(), role: z.string().optional().describe('e.g. Designer, Developer, Marketer (TOGETHER only)') })).optional().describe('2-8 people for TOGETHER or OFFER (ignore assigneeId then)'),
      needsClientApproval: z.boolean().optional(),
      severity:            z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']).optional(),
      stepsToReproduce:    z.array(z.string()).optional(),
      expectedBehavior:    z.string().optional(),
      actualBehavior:      z.string().optional(),
    },
    async (args) => { try { return ok(await desk.post('/api/tasks', args)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'update_task_status',
    'Move a task through the pipeline: TO_DO -> IN_PROGRESS -> INTERNAL_REVIEW -> CLIENT_REVIEW -> DONE -> CLOSED. '
    + 'Non-admins can only move one step forward at a time, or any number of steps backward (Desk refuses a skip). '
    + 'A task blocked by an unfinished dependency cannot move to IN_PROGRESS. '
    + 'Moving to CLOSED requires actualMinutes (total minutes actually spent).',
    {
      id:             z.string(),
      status:         z.enum(['TO_DO', 'IN_PROGRESS', 'INTERNAL_REVIEW', 'CLIENT_REVIEW', 'DONE', 'CLOSED']),
      actualMinutes:  z.number().optional().describe('Required when status is CLOSED'),
      completionNote: z.string().optional(),
    },
    async ({ id, ...body }) => { try { return ok(await desk.patch(`/api/tasks/${id}`, body)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'assign_task',
    'Assign a task to an employee, or pass null to unassign.',
    { id: z.string(), assigneeId: z.string().nullable() },
    async ({ id, assigneeId }) => { try { return ok(await desk.patch(`/api/tasks/${id}`, { assigneeId })); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'update_task',
    'Update arbitrary fields on a task: title, description, priority, dueDate, client/project/team/phase, gate flag, etc. '
    + 'For status changes use update_task_status instead (it enforces the pipeline rules).',
    {
      id:                  z.string(),
      title:               z.string().optional(),
      description:         z.string().optional(),
      priority:            z.enum(['P0', 'P1', 'P2', 'P3']).optional(),
      dueDate:             z.string().nullable().optional(),
      clientId:            z.string().optional(),
      projectId:           z.string().nullable().optional().describe('Pass null to clear the project — a task can have a Client without a Project'),
      team:                z.enum(['MARKETING', 'DESIGN', 'DEV', 'KEY_ACCOUNTS', 'OPS', 'WAREHOUSE', 'ADS']).nullable().optional(),
      phase:               z.enum(['RESEARCH', 'FORECAST', 'BUILD', 'LAUNCH', 'OPTIMIZE']).nullable().optional(),
      isGate:              z.boolean().optional(),
      isPrivate:           z.boolean().optional(),
      needsClientApproval: z.boolean().optional(),
    },
    async ({ id, ...body }) => { try { return ok(await desk.patch(`/api/tasks/${id}`, body)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'add_task_dependency',
    'Make one task depend on another (the task cannot move to IN_PROGRESS until its dependency reaches Done/Closed). Rejected if it would create a cycle.',
    { taskId: z.string(), dependsOnTaskId: z.string() },
    async ({ taskId, dependsOnTaskId }) => {
      try {
        const { data: task } = await desk.get<{ data: TaskRef }>(`/api/tasks/${taskId}`);
        const next = [...new Set([...(task.dependsOn ?? []), dependsOnTaskId])];
        return ok(await desk.patch(`/api/tasks/${taskId}`, { dependsOn: next }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'remove_task_dependency',
    'Remove a dependency from a task.',
    { taskId: z.string(), dependsOnTaskId: z.string() },
    async ({ taskId, dependsOnTaskId }) => {
      try {
        const { data: task } = await desk.get<{ data: TaskRef }>(`/api/tasks/${taskId}`);
        const next = (task.dependsOn ?? []).filter((id) => id !== dependsOnTaskId);
        return ok(await desk.patch(`/api/tasks/${taskId}`, { dependsOn: next }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'add_comment',
    'Post a plain-text comment on a task.',
    { taskId: z.string(), text: z.string() },
    async ({ taskId, text }) => {
      try {
        const body = {
          body:             { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
          bodyText:         text,
          mentionedUserIds: [],
        };
        return ok(await desk.post(`/api/tasks/${taskId}/comments`, body));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'finish_task_work',
    'Close the loop on a Desk task after the work for it was done here: posts a note saying what was done (with the output link), '
    + 'then moves the task forward. An admin\'s task goes to Done; anyone else\'s goes to Internal Review so a person checks it; '
    + 'on a shared (TOGETHER) task only the caller\'s own part is ticked. Never moves a task backward and never closes it '
    + '(closing needs the minutes spent: use update_task_status). Call this once the work is really finished and delivered, '
    + 'not for partial progress (use add_comment for that). Accepts the task id or its number, e.g. TASK-566.',
    {
      id:      z.string().describe('Task id, or its number such as TASK-566'),
      summary: z.string().min(3).describe('What was done, in one or two plain sentences'),
      link:    z.string().optional().describe('Link to the output (file, page, workflow), if there is one'),
      moveTo:  z.enum(['INTERNAL_REVIEW', 'CLIENT_REVIEW', 'DONE']).optional().describe('Only when the person asks for a specific stage'),
    },
    async ({ id, summary, link, moveTo }) => {
      try {
        let task: TaskRef | undefined;
        if (/^[a-z]+-\d+$/i.test(id.trim())) {
          const found = await desk.get<{ data: TaskRef[] }>(`/api/tasks${qs({ humanId: id.trim().toUpperCase() })}`);
          task = found.data?.[0];
          if (!task) return toolErr(new DeskApiError(404, `No task ${id.trim().toUpperCase()} that you can see.`));
        } else {
          task = (await desk.get<{ data: TaskRef }>(`/api/tasks/${id}`)).data;
        }
        const plan = planTaskFinish(task as never, ctx.user ?? {}, moveTo);
        if (plan.kind === 'stop') return toolErr(new DeskApiError(400, plan.reason));

        const text = finishComment(summary, link);
        await desk.post(`/api/tasks/${task.id}/comments`, {
          body:             { type: 'doc', content: text.split('\n').map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) },
          bodyText:         text,
          mentionedUserIds: [],
        });

        let movedTo: string | null = null;
        let note = plan.kind === 'none' ? plan.reason : '';
        if (plan.kind === 'status') {
          for (const step of finishSteps(task.status, plan.to, ctx.user?.role === 'ADMIN')) {
            try { await desk.patch(`/api/tasks/${task.id}`, { status: step }); movedTo = finishLabel(step); }
            catch (e) {
              const why = e instanceof DeskApiError ? e.message : String(e);
              note = `The note is posted, but the task could not move to ${finishLabel(step)}: ${why}`;
              break;
            }
          }
        } else if (plan.kind === 'part') {
          await desk.post(`/api/tasks/${task.id}/part`, { done: true });
          note = 'Your part is marked done. The task moves to Internal Review when every part is done.';
        }
        return ok({ task: task.humanId, title: task.title, commentPosted: true, was: finishLabel(task.status), movedTo, note: note || undefined });
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'create_announcement',
    'Post a company-wide announcement to the Workspace feed (Admin only). Notifies every employee.',
    {
      title:    z.string(),
      body:     z.string().describe('Plain text — a blank line between lines starts a new paragraph'),
      isPinned: z.boolean().optional().describe('Pin to the top of the feed'),
    },
    async ({ title, body, isPinned }) => {
      try {
        return ok(await desk.post('/api/announcements', { title, body: toTiptapDoc(body), isPinned }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'create_wiki_article',
    'Create a new Company Wiki article (Admin only). Notifies every employee.',
    {
      title:    z.string(),
      content:  z.string().describe('Plain text — a blank line between lines starts a new paragraph'),
      category: z.string().optional().describe('Defaults to "General"'),
    },
    async ({ title, content, category }) => {
      try {
        return ok(await desk.post('/api/wiki', { title, content: toTiptapDoc(content), category }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'update_wiki_article',
    'Edit an existing Company Wiki article\'s title, content, and/or category (Admin only). Notifies every employee.',
    {
      id:       z.string().describe('Article id, from list_wiki_articles'),
      title:    z.string().optional(),
      content:  z.string().optional().describe('Plain text — a blank line between lines starts a new paragraph'),
      category: z.string().optional(),
    },
    async ({ id, content, ...rest }) => {
      try {
        const body = { ...rest, ...(content !== undefined ? { content: toTiptapDoc(content) } : {}) };
        return ok(await desk.patch(`/api/wiki/${id}`, body));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'create_poll',
    'Create a team poll (Admin only). Notifies every employee.',
    {
      question:  z.string(),
      options:   z.array(z.string()).min(2).max(8),
      expiresAt: z.string().optional().describe('ISO datetime the poll closes at, e.g. 2026-10-15T00:00:00Z'),
    },
    async ({ question, options, expiresAt }) => {
      try {
        return ok(await desk.post('/api/polls', { question, options, expiresAt }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'vote_poll',
    'Cast the token owner\'s vote on a poll (one vote per person, cannot be changed after).',
    { pollId: z.string(), optionIndex: z.number().int().min(0).describe('0-based index into the poll\'s options array') },
    async ({ pollId, optionIndex }) => {
      try { return ok(await desk.post(`/api/polls/${pollId}/vote`, { optionIndex })); }
      catch (e) { return toolErr(e); }
    },
  );

  // -- Attendance timeline, heads-ups and work-from-anywhere --

  server.tool(
    'get_team_timeline',
    'Monthly attendance timeline for the whole team (Admin only): per-person summary (full days, leave, absences, average hours, early-leave and late-arrival notices) plus the notable days - planned leave, heads-up notices and unplanned absences. People set to "ANYWHERE" (e.g. founders) are never counted absent.',
    {
      month:  z.string().regex(/^\d{4}-\d{2}$/).optional().describe('yyyy-MM, defaults to the current month'),
      userId: z.string().optional().describe('Only this person (id from list_employees)'),
    },
    async ({ month, userId }) => {
      try { return ok(compactTimeline(await desk.get<TimelineLite>(`/api/attendance/timeline${qs({ month })}`), userId)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'get_heads_up',
    'What is coming up: planned leave (approved and pending) plus "leaving early" / "coming in late" notices for the next N days. Admins see the whole team, everyone else only their own. Each notice item has an id usable with cancel_attendance_notice.',
    { days: z.number().int().min(1).max(60).optional().describe('How many days ahead, default 14') },
    async ({ days }) => {
      try { return ok(await desk.get(`/api/attendance/heads-up${qs({ days })}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'give_attendance_notice',
    'Give the admins a heads-up, on behalf of the token owner, that they will leave early or arrive late on a given day. It appears on the admin Team Timeline and notifies admins. Planned leave is separate - use the leave flow for that.',
    {
      date:         z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('yyyy-MM-dd, today or up to 90 days ahead, not a Sunday'),
      type:         z.enum(['LEAVING_EARLY', 'LATE_ARRIVAL']),
      expectedTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe('24h IST time: when they will leave, or arrive by, e.g. 16:00'),
      reason:       z.string().min(3).max(300),
    },
    async (args) => {
      try { return ok(await desk.post('/api/attendance/notices', args)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'cancel_attendance_notice',
    'Cancel a leaving-early / late-arrival heads-up (owners can cancel their own, Admins can cancel any). Get the id from get_heads_up.',
    { id: z.string() },
    async ({ id }) => {
      try { return ok(await desk.delete(`/api/attendance/notices/${id}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'set_attendance_mode',
    'Set whether someone must clock in (Admin only). ANYWHERE = works from anywhere (typically founders / co-founders): no clock-in needed and never shown as absent. CLOCK_IN = the normal mode.',
    {
      userId: z.string().describe('Employee id, from list_employees'),
      mode:   z.enum(['CLOCK_IN', 'ANYWHERE']),
    },
    async ({ userId, mode }) => {
      try { return ok(await desk.patch(`/api/employees/${userId}`, { attendanceMode: mode })); }
      catch (e) { return toolErr(e); }
    },
  );

  // -- Company holiday calendar --

  server.tool(
    'list_holidays',
    'List the company holiday calendar (mandatory leave days like Diwali, Pongal, New Year) for a year, or just the next few upcoming ones. Everyone can read it.',
    {
      year:     z.number().int().min(2020).max(2100).optional().describe('Calendar year, defaults to the current year'),
      upcoming: z.number().int().min(1).max(20).optional().describe('Instead of a year: the next N holidays from today'),
    },
    async ({ year, upcoming }) => {
      try { return ok(await desk.get(`/api/holidays${qs({ year, upcoming })}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'set_holidays',
    'Add or update many company holidays at once (Admin only). mode "merge" adds new dates and updates matching ones, leaving others alone. mode "replaceYear" makes that year match the list exactly (holidays in that year not listed are removed) - confirm with the user before using it. Notifies every employee.',
    {
      rows: z.array(z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('yyyy-MM-dd'),
        name: z.string().min(2).max(80),
        note: z.string().max(200).optional(),
      })).min(1).max(200),
      mode: z.enum(['merge', 'replaceYear']).optional().describe('Default merge'),
      year: z.number().int().min(2020).max(2100).optional().describe('Required for replaceYear; every date must fall in it'),
    },
    async (args) => {
      try { return ok(await desk.post('/api/holidays/bulk', args)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'update_holiday',
    'Change one holiday\'s date, name or note (Admin only). Notifies every employee when the date or name changes. Get the id from list_holidays.',
    {
      id:   z.string(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      name: z.string().min(2).max(80).optional(),
      note: z.string().max(200).optional(),
    },
    async ({ id, ...rest }) => {
      try { return ok(await desk.patch(`/api/holidays/${id}`, rest)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'delete_holiday',
    'Remove one holiday from the company calendar (Admin only). Notifies every employee. Get the id from list_holidays.',
    { id: z.string() },
    async ({ id }) => {
      try { return ok(await desk.delete(`/api/holidays/${id}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  // -- Shared work: together / anyone --

  server.tool(
    'accept_task',
    'Accept a task that was OFFERED to a group (assignMode OFFER). The first person to accept becomes the single assignee and everyone else is released. Fails with 409 if someone already took it.',
    { id: z.string().describe('Task id') },
    async ({ id }) => {
      try { return ok(await desk.post(`/api/tasks/${id}/accept`, {})); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'mark_task_part',
    'On a TOGETHER task, mark the token owner\'s own part as done (or reopen it). When the last part is done the task moves to Internal Review automatically; reopening a part sends it back to In Progress. Admins/creators can pass userId to tick someone else\'s part.',
    {
      id:     z.string().describe('Task id'),
      done:   z.boolean(),
      userId: z.string().optional(),
    },
    async ({ id, ...body }) => {
      try { return ok(await desk.post(`/api/tasks/${id}/part`, body)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'set_task_people',
    'Change who is on a task, or how (Admin or the task\'s creator only). mode SINGLE = one owner (pass assigneeId); TOGETHER = people with roles each own a part; OFFER = offered to a group, first to accept takes it (only before the task has started). Presets: a web page needs a Designer + Developer; a live ad deployment needs a Marketer + Designer.',
    {
      id:         z.string().describe('Task id'),
      mode:       z.enum(['SINGLE', 'TOGETHER', 'OFFER']),
      people:     z.array(z.object({ userId: z.string(), role: z.string().optional() })).optional(),
      assigneeId: z.string().nullable().optional().describe('SINGLE only'),
    },
    async ({ id, people, ...rest }) => {
      try { return ok(await desk.put(`/api/tasks/${id}/people`, { ...rest, people: people ?? [] })); }
      catch (e) { return toolErr(e); }
    },
  );

  // -- Meta Ads (Admin only) --

  server.tool(
    'list_meta_accounts',
    'List the Meta ad accounts the portal knows about (Admin only): which are being tracked, which client each is linked to, currency, and when it last synced. Use the id from here with get_meta_ads_summary, map_meta_account and sync_meta_account.',
    {},
    async () => {
      try { return ok(await desk.get('/api/meta/accounts')); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'get_meta_ads_summary',
    'Meta Ads performance for a date range (Admin only): spend, results and cost per result with the change versus the previous period, reach/clicks/CTR/CPC/CPM, ROAS when there is purchase revenue, every result type including custom conversions, and the top campaigns. Spend is never added across currencies - pass currency to pick one. Narrow with clientId or accountId (portal ids).',
    {
      from:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('yyyy-MM-dd, default 30 days ago'),
      to:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('yyyy-MM-dd, default today'),
      clientId:  z.string().optional().describe('Portal client id (from list_clients)'),
      accountId: z.string().optional().describe('Portal Meta account id (from list_meta_accounts)'),
      currency:  z.string().optional().describe('e.g. INR, USD'),
    },
    async (args) => {
      try {
        const q = qs(args);
        const overview = await desk.get<{ data: { currency: string | null } }>(`/api/meta/overview${q}`);
        const campaigns = await desk.get(`/api/meta/objects${qs({ ...args, currency: args.currency ?? overview.data.currency ?? undefined, level: 'CAMPAIGN' })}`);
        return ok({ overview: overview.data, campaigns });
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'map_meta_account',
    'Change how a Meta ad account is tracked (Admin only): link it to a portal client (always a deliberate choice, never matched by name), switch tracking on or off, or pick its headline result (e.g. leads, purchases, messages, link_clicks, or custom:<id>). Pass clientId null to unlink.',
    {
      id:           z.string().describe('Portal Meta account id (from list_meta_accounts)'),
      clientId:     z.string().nullable().optional(),
      isEnabled:    z.boolean().optional(),
      resultAction: z.string().nullable().optional(),
    },
    async ({ id, ...body }) => {
      try { return ok(await desk.patch(`/api/meta/accounts/${id}`, body)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'sync_meta_account',
    'Pull fresh Meta data for one tracked account right now (Admin only), for up to 31 days at a time (default: the last 7). The portal also does this automatically every morning.',
    {
      accountId: z.string().describe('Portal Meta account id'),
      since:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      until:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    },
    async (args) => {
      try { return ok(await desk.post('/api/meta/sync', args)); }
      catch (e) { return toolErr(e); }
    },
  );

  // -- Amazon Ads --
  // Every account is tied to one client; each person sees only the clients they may see (their own as KAM; admins and
  // Operations see all). Accounts an admin has not switched on and linked are visible to admins only.

  server.tool(
    'list_amazon_accounts',
    'List the Amazon Ads accounts (profiles) you may see: name, country, currency, seller/vendor, which client (and brand) each is linked to, '
    + 'whether Desk may change it (canWrite: true / false = read-only Viewer access / null = not checked yet), and when it last synced. '
    + 'Also says whether Backbone\'s Amazon login is connected and how many days are left before its yearly consent expires. '
    + 'Admins also see accounts not yet tracked or linked. Use the id from here with map_amazon_account and sync_amazon_account. Accounts an admin hid are left out (hiddenCount says how many); includeHidden lists them too.',
    { includeHidden: z.boolean().optional() },
    async ({ includeHidden }) => {
      try { return ok(await desk.get(`/api/amazon/accounts${qs({ hidden: includeHidden ? 1 : undefined })}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'map_amazon_account',
    'Change how an Amazon Ads account is tracked (Admin only): link it to a Desk client (always a deliberate choice, never matched by name), '
    + 'optionally to one of that client\'s brands, and switch tracking on or off. Pass clientId null to unlink; brand null for the whole client. '
    + 'Changing the client clears the brand.',
    {
      id:        z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      clientId:  z.string().nullable().optional().describe('Desk client id (from list_clients)'),
      brand:     z.string().nullable().optional().describe('One of the client\'s brand names'),
      isEnabled: z.boolean().optional(),
    },
    async ({ id, ...body }) => {
      try { return ok(await desk.patch(`/api/amazon/accounts/${id}`, body)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'hide_amazon_accounts',
    'Take Amazon Ads accounts Backbone does not work on off Desk\'s list, or bring them back with hidden:false (Admin only). They stay hidden '
    + 'when accounts are found again. Nothing changes on Amazon. Tracked accounts are refused: switch tracking off first.',
    {
      ids:    z.array(z.string()).min(1).max(100).describe('Desk Amazon account ids (from list_amazon_accounts)'),
      hidden: z.boolean(),
    },
    async (args) => {
      try { return ok(await desk.post('/api/amazon/accounts/hide', args)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'sync_amazon_account',
    'Refresh one Amazon Ads account from Amazon right now (its name, currency, timezone and whether Amazon still lists it for our login). '
      + 'days N also re-pulls the reports for the last N days (admins up to 90, others up to 7); Amazon builds each report in 1-15 minutes, '
      + 'so call this again about 15 minutes later (without days) to collect them; otherwise the next daily run does. Desk already pulls yesterday every morning at 08:00 IST. '
    + 'checkWrite true (Admin only) also tests whether Desk may change the account, by re-saving one campaign with the state it already has; '
    + 'nothing changes in the account. Allowed for admins and for people who may see the account\'s client.',
    {
      id:         z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      checkWrite: z.boolean().optional(),
      days:       z.number().int().min(1).max(90).optional(),
    },
    async ({ id, checkWrite, days }) => {
      try { return ok(await desk.post(`/api/amazon/accounts/${id}/sync`, { checkWrite, days })); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_campaign_summary',
    'Amazon Ads performance for one account (accountId) or every account of a client (clientId), or all accounts you may see: '
    + 'spend, sales, orders, units, ACOS, ROAS, CPC, CTR, CVR, the % change on the previous period of the same length, the split by '
    + 'SP/SB/SD, the top campaigns by spend (overTarget = ACOS above the account\'s target) and spend on campaigns with no order. '
    + 'Default range: the 30 days ending yesterday on the account\'s own calendar. Money is in each account\'s own currency: never add '
    + 'accounts in different currencies. Data comes from Desk\'s daily Amazon reports (updated each morning); SP sales keep arriving for '
    + 'up to 14 days, so the last few days look a little low. Start here, then drill in with the other amazon_ tools. ' + PLAYBOOK_HINT,
    {
      accountId: z.string().optional().describe('Desk Amazon account id (from list_amazon_accounts)'),
      clientId:  z.string().optional().describe('Desk client id: every tracked account of that client'),
      from:      z.string().optional().describe('yyyy-MM-dd'),
      to:        z.string().optional().describe('yyyy-MM-dd'),
      adType:    z.enum(['SP', 'SB', 'SD']).optional(),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/insights/summary${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_search_terms',
    'The customer search terms that triggered one account\'s SP and SB ads (only terms with a click, spend or order are kept), with '
    + 'ACOS/ROAS/CPC/CTR/CVR and the keyword or target that matched them. Each row carries playbook signals: negative_candidate '
    + '(spend, no order), bid_cut (ACOS above target), harvest_candidate (converting well and not yet an exact keyword). Filter with '
    + 'signal, minClicks, campaignId or search; sort by spend (default), sales, orders, acos or clicks. isAsin marks product (ASIN) '
    + 'searches, which are negated as ASINs, not keywords. To act on a row, use amazon_preview_change. ' + PLAYBOOK_HINT,
    {
      accountId:  z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      from:       z.string().optional(), to: z.string().optional(),
      adType:     z.enum(['SP', 'SB']).optional(),
      campaignId: z.string().optional(),
      signal:     z.enum(['negative_candidate', 'bid_cut', 'harvest_candidate']).optional(),
      minClicks:  z.number().int().min(0).optional(),
      search:     z.string().optional().describe('Only terms containing this text'),
      sort:       z.enum(['spend', 'sales', 'orders', 'acos', 'clicks']).optional(),
      limit:      z.number().int().min(1).max(100).optional().describe('Default 50'),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/insights/search-terms${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_keywords_targets',
    'Keywords and product/audience targets of one account with their performance AND their live state and bid read from Amazon now '
    + '(bidIsDefault = no own bid, the ad group default applies). Signals: bid_cut (ACOS above target, with suggestedBid at most 30% '
    + 'lower), bid_raise (good ACOS, 2+ orders, few impressions; suggestedBid +20%), negative_candidate. enabledWithNoData counts live '
    + 'targets that got no impressions in the range. Filter with signal, campaignId, minClicks or search. ' + PLAYBOOK_HINT,
    {
      accountId:  z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      from:       z.string().optional(), to: z.string().optional(),
      adType:     z.enum(['SP', 'SB', 'SD']).optional(),
      campaignId: z.string().optional(),
      signal:     z.enum(['bid_cut', 'bid_raise', 'negative_candidate']).optional(),
      minClicks:  z.number().int().min(0).optional(),
      search:     z.string().optional(),
      sort:       z.enum(['spend', 'sales', 'orders', 'acos', 'clicks']).optional(),
      limit:      z.number().int().min(1).max(100).optional().describe('Default 50'),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/insights/targets${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_placements',
    'Performance by placement (top of search, rest of search, product pages; SB home/other) per campaign for one account, with ACOS '
    + 'and ROAS. Use it to judge placement bid adjustments: a placement far below target ACOS may deserve a higher top-of-search '
    + 'adjustment, one far above it a lower one.',
    {
      accountId:  z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      from:       z.string().optional(), to: z.string().optional(),
      adType:     z.enum(['SP', 'SB']).optional(),
      campaignId: z.string().optional(),
      sort:       z.enum(['spend', 'sales', 'orders', 'acos', 'clicks']).optional(),
      limit:      z.number().int().min(1).max(200).optional(),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/insights/placements${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_budget_status',
    'Live campaign budgets of one account read from Amazon now: state, daily budget, how much of today\'s budget is used (where Amazon '
    + 'reports it), average daily spend over the last 7 days (or from-to) against the budget, and ACOS. budgetCappedWinner marks '
    + 'campaigns that spend (nearly) their whole budget at or below target ACOS: candidates for a budget raise of at most 50% per step.',
    {
      accountId: z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      from:      z.string().optional(), to: z.string().optional(),
      adType:    z.enum(['SP', 'SB', 'SD']).optional(),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/insights/budgets${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'set_amazon_target_acos',
    'Set one Amazon account\'s target ACOS in % (e.g. 30), or null to clear it. The amazon_ tools judge bids, negatives and budgets '
    + 'against it. Admins and the account lead of the linked client only.',
    {
      accountId:  z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      targetAcos: z.number().min(1).max(200).nullable(),
    },
    async ({ accountId, targetAcos }) => {
      try { return ok(await desk.patch(`/api/amazon/accounts/${accountId}/settings`, { targetAcos })); }
      catch (e) { return toolErr(e); }
    },
  );
  // ── Amazon changes: preview -> the person says yes -> apply; undo within 7 days ──
  // Every rule (bids +-30%, budgets +-50%, 50 items, never delete, approvers, kill switch) is enforced by Desk, not here.

  const amazonChangeItems = z.array(z.record(z.string(), z.unknown())).min(1).max(50);

  server.tool(
    'amazon_preview_change',
    'Preview an Amazon ads change. Changes NOTHING on Amazon: it reads the live values, checks Desk\'s rules and returns a changeId '
    + 'with each item\'s before and after. Show the person every item, then call amazon_apply_change only after they clearly say yes. '
    + 'Rules enforced by Desk: bids move at most 30% and budgets at most 50% per step, at most 50 items, nothing is deleted, the account '
    + 'must have Changes switched on, and only the client\'s Amazon approvers can apply. change.type and its items:\n'
    + '- bid: { adType: SP|SB|SD, targetId (keyword or target id), bid OR changePercent }\n'
    + '- budget: { adType, campaignId, budget OR changePercent } (daily budget)\n'
    + '- state: { adType, entity: campaign|adGroup|keyword|target, id, state: ENABLED|PAUSED }\n'
    + '- negative: { adType: SP|SB, campaignId, adGroupId? (needed for SB and for ASINs), keywordText + matchType NEGATIVE_EXACT|NEGATIVE_PHRASE, OR asin }\n'
    + '- keyword: { adType: SP|SB, campaignId, adGroupId, keywordText, matchType EXACT|PHRASE|BROAD, bid }\n'
    + 'Take ids from amazon_keywords_targets, amazon_search_terms and amazon_budget_status. The preview expires after 30 minutes.',
    {
      accountId: z.string().describe('Desk Amazon account id (from list_amazon_accounts)'),
      reason:    z.string().max(500).optional().describe('Why, in one line (kept in the change log)'),
      change:    z.object({
        type:  z.enum(['bid', 'budget', 'state', 'negative', 'keyword']),
        items: amazonChangeItems,
      }),
    },
    async (args) => {
      try { return ok(await desk.post('/api/amazon/changes', args)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_apply_change',
    'Apply a previewed Amazon change on Amazon. Call ONLY after the person has seen the preview and said yes to it in this conversation. '
    + 'Only the client\'s Amazon approvers can apply; Desk checks every value again against Amazon and skips anything changed since the preview.',
    { changeId: z.string().describe('changeId from amazon_preview_change') },
    async ({ changeId }) => {
      try { return ok(await desk.post(`/api/amazon/changes/${changeId}/apply`, {})); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_undo_change',
    'Undo an applied Amazon change (within 7 days): puts back the old bids, budgets and states, and archives negatives and keywords Desk added. '
    + 'Items changed again on Amazon since are left alone. Approvers only; confirm with the person first.',
    { changeId: z.string().describe('changeId from amazon_preview_change or amazon_change_log') },
    async ({ changeId }) => {
      try { return ok(await desk.post(`/api/amazon/changes/${changeId}/undo`, {})); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_change_log',
    'The Amazon changes Desk made (or previewed) for the accounts you may see: who, when, each item\'s before and after, and Amazon\'s answer. '
    + 'Newest first. Status is PREVIEW, APPLIED, PARTIAL, FAILED, UNDONE, UNDO_PARTIAL or EXPIRED (expired are hidden unless asked for).',
    {
      accountId: z.string().optional().describe('Desk Amazon account id (from list_amazon_accounts)'),
      clientId:  z.string().optional().describe('Only this client (from list_clients)'),
      status:    z.string().optional(),
      limit:     z.number().int().min(1).max(100).optional(),
    },
    async (args) => {
      try { return ok(await desk.get(`/api/amazon/changes${qs(args)}`)); }
      catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'amazon_changes_switch',
    'Read or set the Amazon kill switch. With no "paused", says whether Desk may change Amazon right now. paused:true stops every apply '
    + 'at once (undo still works); paused:false resumes. Setting it is for admins only.',
    {
      paused: z.boolean().optional(),
      reason: z.string().max(300).optional(),
    },
    async ({ paused, reason }) => {
      try {
        if (paused === undefined) return ok(await desk.get('/api/amazon/changes/settings'));
        return ok(await desk.patch('/api/amazon/changes/settings', { paused, reason }));
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'set_amazon_approvers',
    'Set who may apply and undo Amazon changes for one client (admins only). Replaces the whole list; send [] to remove all. '
    + 'Take user ids from list_employees. Read the current approvers with no userIds.',
    {
      clientId: z.string().describe('Client id (from list_clients)'),
      userIds:  z.array(z.string()).max(20).optional(),
    },
    async ({ clientId, userIds }) => {
      try {
        if (!userIds) return ok(await desk.get(`/api/amazon/approvers${qs({ clientId })}`));
        return ok(await desk.put('/api/amazon/approvers', { clientId, userIds }));
      } catch (e) { return toolErr(e); }
    },
  );


  server.tool(
    'list_cases',
    'List marketplace cases (Amazon, Flipkart, Noon and others) for the brands you can see, plus cases assigned to you. '
    + 'Each has the case ID, platform, brand, status, assignees and its updates.',
    {
      clientId: z.string().optional().describe('Only this client (from list_clients)'),
      open:     z.boolean().optional().describe('Only cases that are not resolved or closed'),
    },
    async ({ clientId, open }) => { try { return ok(await desk.get(`/api/cases${qs({ clientId, open: open ? 1 : undefined })}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'update_case',
    'Add an update to a marketplace case, change its status, or set who is assigned (several people allowed). Send only what changes. '
    + 'Status is one of OPEN, WAITING_MARKETPLACE, WAITING_BRAND, RESOLVED, CLOSED. client:true shares the update with the brand.',
    {
      id:          z.string().describe('Case id from list_cases (not the marketplace case ID)'),
      text:        z.string().max(2000).optional(),
      status:      z.enum(['OPEN', 'WAITING_MARKETPLACE', 'WAITING_BRAND', 'RESOLVED', 'CLOSED']).optional(),
      client:      z.boolean().optional(),
      assigneeIds: z.array(z.string()).max(10).optional().describe('Employee ids (from list_employees); replaces the current list'),
    },
    async ({ id, ...body }) => { try { return ok(await desk.patch(`/api/cases/${id}`, body)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'list_ad_budgets',
    'Monthly ad budgets per brand and platform (amount and currency) for a month, plus last month\'s, for the brands you can see.',
    { month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM; default this month'), clientId: z.string().optional() },
    async ({ month, clientId }) => { try { return ok(await desk.get(`/api/budgets${qs({ month, clientId })}`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'set_ad_budgets',
    'Set one brand\'s ad budgets for a month. Replaces that brand\'s rows for the month, so send every platform.',
    {
      clientId: z.string(), month: z.string().regex(/^\d{4}-\d{2}$/),
      rows: z.array(z.object({ platform: z.string(), amount: z.number().min(0), currency: z.string().length(3).default('INR') })).max(40),
    },
    async (body) => { try { return ok(await desk.put('/api/budgets', body)); } catch (e) { return toolErr(e); } },
  );

  // ── Client reports (a brand's private dashboard: one HTML file + its Excel workbooks) ─────────────────────────

  server.tool(
    'list_reports',
    'List one client\'s reports (private dashboards such as "Amazon P&L") with their versions, which version is published, and how '
    + 'the client link stands (on, off, expired, last opened, times opened). The link address itself only comes back for an admin or '
    + 'the client\'s account lead. Reports are switched on client by client; a client without them answers enabled: false.',
    { clientId: z.string().describe('Client id (from list_clients)') },
    async ({ clientId }) => { try { return ok(await desk.get(`/api/clients/${clientId}/reports`)); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'create_report_upload',
    'Start a new DRAFT version of a client report. Returns a draft versionId and one short-lived upload address per file (about 15 '
    + 'minutes). The files are NOT sent through this tool: send each one straight to its address, exactly as it is on disk, e.g. '
    + 'curl -sS -X PUT -H "Content-Type: application/octet-stream" --data-binary @"file.xlsx" "<uploadUrl>?part=1". A file larger than '
    + 'maxBytesPerRequest goes in parts of exactly that many bytes (the last one smaller), ?part=1, ?part=2, ... Then call '
    + 'finish_report_upload. A version is exactly one .html file plus any .xlsx workbooks it links to by file name; nothing else is '
    + 'accepted. Give reportId for an existing report, or title to use the report with that title (it is created if the client has '
    + 'none by that name). The client keeps seeing the published version until publish_report_version.',
    {
      clientId: z.string().describe('Client id (from list_clients)'),
      reportId: z.string().optional().describe('Report id from list_reports'),
      title:    z.string().max(120).optional().describe('Report title, e.g. "Amazon P&L" (used when reportId is not given)'),
      dataUpTo: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('The last month of data in this version, YYYY-MM'),
      files:    z.array(z.object({ name: z.string().describe('File name ending in .html or .xlsx'), size: z.number().int().positive().describe('Exact size in bytes') })).min(1).max(13),
    },
    async ({ clientId, reportId, title, dataUpTo, files }) => {
      try {
        let id = reportId;
        if (!id) {
          if (!title?.trim()) return toolErr('Give reportId (from list_reports) or a title.');
          const list = await desk.get<{ enabled: boolean; reports: { id: string; title: string; archived: boolean }[] }>(`/api/clients/${clientId}/reports`);
          if (!list.enabled) return toolErr('Reports are not switched on for this client.');
          const want = title.trim().toLowerCase();
          id = list.reports.find((r) => !r.archived && r.title.trim().toLowerCase() === want)?.id
            ?? (await desk.post<{ id: string }>(`/api/clients/${clientId}/reports`, { title: title.trim() })).id;
        }
        return ok({ reportId: id, ...(await desk.post<Record<string, unknown>>(`/api/client-reports/${id}/uploads`, { files, dataUpTo })) });
      } catch (e) { return toolErr(e); }
    },
  );

  server.tool(
    'finish_report_upload',
    'After every file of a draft version has been sent to its upload address: checks the files arrived whole and really are .html / '
    + '.xlsx, stores them privately, and returns a preview link (it opens for signed-in Desk staff). The version stays a draft.',
    { versionId: z.string().describe('versionId from create_report_upload') },
    async ({ versionId }) => { try { return ok(await desk.post(`/api/client-reports/versions/${versionId}/finish`, {})); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'publish_report_version',
    'Make a version the one the client sees at their private link (the link itself does not change). Publishing an older version is '
    + 'how to go back. Only an admin or the client\'s account lead may do this. Ask the person before calling it.',
    { versionId: z.string().describe('A version id from list_reports or create_report_upload') },
    async ({ versionId }) => { try { return ok(await desk.post(`/api/client-reports/versions/${versionId}/publish`, {})); } catch (e) { return toolErr(e); } },
  );

  server.tool(
    'get_report_link',
    'The client\'s private link for a report and how it stands (on, off, expired, password required, last opened). Never returns the '
    + 'password: it is only stored hashed, and a new one is set in Desk on the client\'s Reports tab. Only an admin or the account lead.',
    { reportId: z.string().describe('Report id from list_reports') },
    async ({ reportId }) => { try { return ok(await desk.get(`/api/client-reports/${reportId}/link`)); } catch (e) { return toolErr(e); } },
  );
}
