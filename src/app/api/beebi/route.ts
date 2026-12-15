import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { getISTDateString } from '@/lib/attendance';
import { ACTION_KINDS, ACTIONS_PROMPT, MAX_ACTIONS, buildAction, type BeebiAction, type Lookup } from '@/lib/beebiActions';
import { BEEBI_SYSTEM, DAILY_QUESTIONS, MAX_READS, VIEWS, recentTurns, trimRead, viewUrl, type ChatTurn } from '@/lib/beebi';

export const maxDuration = 60;

/** The model is a setting: claude-opus-5-5 by default; set BEEBI_MODEL=claude-haiku-5-5 for a much smaller bill. */
const MODEL = process.env.BEEBI_MODEL || 'claude-opus-5-5';
const HAS_FALLBACKS = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(MODEL);

const READ_DESK: Anthropic.Beta.BetaTool = {
  name: 'read_desk',
  description: 'Read one Desk screen\'s data as this person sees it. Pick the view that answers the question; pass only the arguments it lists.\n'
    + Object.entries(VIEWS).map(([k, v]) => `- ${k}: ${v.about}${v.args.length ? ` Args: ${v.args.join(', ')}.` : ''}`).join('\n'),
  input_schema: {
    type: 'object',
    properties: {
      view: { type: 'string', enum: Object.keys(VIEWS) },
      period: { type: 'string' }, status: { type: 'string' }, dueRange: { type: 'string' }, search: { type: 'string' },
      year: { type: 'string' }, month: { type: 'string' }, client: { type: 'string' }, clientId: { type: 'string' }, kind: { type: 'string' },
    },
    required: ['view'],
    additionalProperties: false,
  },
};

const PROPOSE: Anthropic.Beta.BetaTool = {
  name: 'propose_action',
  description: 'Offer a change for the person to confirm with a button. Kinds: task_status (taskId, status, actualMinutes when CLOSED); '
    + 'task_due (taskId, dueDate); task_comment (taskId, text); create_task (title, clientId, estimatedMinutes, optional assigneeId, dueDate, priority P0-P3, description); '
    + 'apply_leave (leaveType CASUAL|SICK|EARNED (privilege leave)|LOP, fromDate, toDate, reason). Dates YYYY-MM-DD. taskId may be the id or the TASK-123 number.',
  input_schema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: [...ACTION_KINDS] },
      taskId: { type: 'string' }, status: { type: 'string' }, actualMinutes: { type: 'number' }, dueDate: { type: 'string' }, text: { type: 'string' },
      title: { type: 'string' }, clientId: { type: 'string' }, assigneeId: { type: 'string' }, estimatedMinutes: { type: 'number' },
      priority: { type: 'string' }, description: { type: 'string' }, leaveType: { type: 'string' }, fromDate: { type: 'string' }, toDate: { type: 'string' }, reason: { type: 'string' },
    },
    required: ['kind'],
    additionalProperties: false,
  },
  cache_control: { type: 'ephemeral' },
};

/** POST { messages: [{ role, text }] } — Beebi's answer, from Desk data only. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'Beebi is not switched on yet.' }, { status: 503 });

  const body = await req.json().catch(() => null) as { messages?: ChatTurn[] } | null;
  const turns = recentTurns(body?.messages ?? []);
  if (!turns.length || turns.at(-1)!.role !== 'user') return NextResponse.json({ error: 'Ask a question.' }, { status: 400 });

  const day = getISTDateString();
  const usage = await prisma.beebiUsage.findFirst({ where: { userId: user.id, day } });
  if ((usage?.questions ?? 0) >= DAILY_QUESTIONS) {
    return NextResponse.json({ error: `You have asked Beebi ${DAILY_QUESTIONS} questions today. Back tomorrow!` }, { status: 429 });
  }

  const cookie = req.headers.get('cookie') ?? '';
  const origin = req.nextUrl.origin;
  const readDesk = async (input: Record<string, unknown>): Promise<string> => {
    const url = viewUrl(String(input.view ?? ''), input);
    if (!url) return 'Unknown view.';
    try {
      const r = await fetch(`${origin}${url}`, { headers: { cookie }, cache: 'no-store' });
      if (!r.ok) return `Desk said ${r.status}: this person cannot see that view.`;
      return trimRead(await r.json());
    } catch { return 'Could not read Desk just now.'; }
  };

  const actions: BeebiAction[] = [];
  const proposeAction = async (input: Record<string, unknown>): Promise<string> => {
    if (actions.length >= MAX_ACTIONS) return `At most ${MAX_ACTIONS} changes at a time.`;
    const found: Lookup = {};
    const ref = String(input.taskId ?? '').trim();
    if (ref) {
      // the task as this person's Desk shows it (404 when they cannot see it)
      const id = /^[A-Z]+-\d+$/i.test(ref) ? (await prisma.task.findUnique({ where: { humanId: ref.toUpperCase() }, select: { id: true } }))?.id : ref;
      const r = id ? await fetch(`${origin}/api/tasks/${encodeURIComponent(id)}`, { headers: { cookie }, cache: 'no-store' }).catch(() => null) : null;
      const t = r?.ok ? (await r.json()).data : null;
      found.task = t ? { id: t.id, label: `${t.humanId} · ${t.title}` } : null;
    }
    if (input.clientId) {
      const c = await prisma.client.findUnique({ where: { id: String(input.clientId) }, select: { id: true, name: true } }).catch(() => null);
      found.client = c;
    }
    if (input.assigneeId) {
      const u = await prisma.user.findFirst({ where: { id: String(input.assigneeId), isActive: true }, select: { id: true, name: true } }).catch(() => null);
      if (!u) return 'That person was not found in Desk.';
      found.person = { id: u.id, name: u.name ?? '' };
    }
    const a = buildAction(String(input.kind ?? ''), input, found, day);
    if (typeof a === 'string') return `Not offered: ${a}`;
    actions.push(a);
    return `Card shown: "${a.title}" (${a.lines.join(' / ')}). Nothing is changed until the person presses Confirm.`;
  };

  // a key not tied to one Console workspace has to name it: BEEBI_WORKSPACE_ID (wrkspc_...)
  const workspace = process.env.BEEBI_WORKSPACE_ID;
  const client = new Anthropic(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {});
  const today = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: t.text }));
  // who is asking and today's date go last, so the system prompt and tool stay cacheable
  messages.push({ role: 'system', content: `Asked by ${user.name ?? 'a team member'} on ${today} (${day}).` });

  let input = 0, output = 0, answer = '';
  try {
    for (let round = 0; round <= MAX_READS; round++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 4000,
        output_config: { effort: 'low' },
        system: [{ type: 'text', text: `${BEEBI_SYSTEM}\n\n${ACTIONS_PROMPT}`, cache_control: { type: 'ephemeral' } }],
        tools: [READ_DESK, PROPOSE],
        // last round: no more reads, answer with what was read
        tool_choice: round === MAX_READS ? { type: 'none' } : { type: 'auto' },
        messages,
        ...(HAS_FALLBACKS ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      });
      input += (res.usage.input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
      output += res.usage.output_tokens ?? 0;

      if (res.stop_reason === 'refusal') { answer = 'Sorry, I can\'t help with that one.'; break; }
      const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || !uses.length) {
        answer = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
        if (res.stop_reason === 'max_tokens' && !answer) answer = 'That answer got too long. Try a narrower question.';
        break;
      }
      messages.push({ role: 'assistant', content: res.content });
      const results = await Promise.all(uses.map(async (u) => ({
        type: 'tool_result' as const, tool_use_id: u.id, content: await (u.name === 'propose_action' ? proposeAction : readDesk)((u.input ?? {}) as Record<string, unknown>),
      })));
      messages.push({ role: 'user', content: results });
    }
  } catch (e) {
    console.error('[beebi]', MODEL, e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    const msg = e instanceof Anthropic.RateLimitError ? 'Beebi is busy, try again in a minute.'
      : e instanceof Anthropic.AuthenticationError ? 'Beebi\'s key is not working. Tell an admin.'
      : e instanceof Anthropic.APIError ? 'Beebi could not answer just now.' : 'Something went wrong.';
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  const add = { questions: { increment: 1 }, inputTokens: { increment: input }, outputTokens: { increment: output } };
  if (usage) await prisma.beebiUsage.update({ where: { id: usage.id }, data: add });
  else await prisma.beebiUsage.create({ data: { userId: user.id, day, questions: 1, inputTokens: input, outputTokens: output } });

  return NextResponse.json({ data: { answer: answer || (actions.length ? 'Please check and confirm below.' : 'I could not find that in Desk.'), actions, left: DAILY_QUESTIONS - (usage?.questions ?? 0) - 1 } });
}
