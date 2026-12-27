import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { postBroadcast } from '@/lib/slack/mirror';
import { istDayKey } from '@/lib/recurringSchedule';
import { FIRST_MONTH, STAR_JUDGES, competes, confirmProblem, isMonth, monthEnd, monthTitle, type StarScore } from '@/lib/starOfMonth';
import { loadStars } from '@/lib/starOfMonthServer';

export const maxDuration = 60;

/**
 * GET ?month=yyyy-MM. Top management sees everyone's points. Everyone else sees their own points, the top three of the
 * month that is running, and a finished month's Star once it is confirmed; until then only that it is being reviewed.
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const today = istDayKey(), asked = req.nextUrl.searchParams.get('month') ?? '', month = isMonth(asked) && asked <= today.slice(0, 7) ? asked : today.slice(0, 7);
  const judge = STAR_JUDGES.has(user.id), over = today > monthEnd(month);
  try {
    const [confirmed, past, own] = await Promise.all([
      prisma.starMonth.findUnique({ where: { id: month } }),
      prisma.starMonth.findMany({ orderBy: { id: 'desc' }, take: 12, select: { id: true, winnerId: true, winnerName: true, why: true } }),
      judge ? prisma.backboneWin.findMany({ where: { removed: false, date: { gte: `${month}-01`, lte: monthEnd(month) } }, orderBy: { date: 'desc' }, select: { id: true, personName: true, date: true, title: true, createdByName: true } }) : [],
    ]);
    const scores = confirmed ? (confirmed.scores as unknown as StarScore[]) : await loadStars(month, judge && req.nextUrl.searchParams.get('fresh') === '1');
    const faces = new Map((await prisma.user.findMany({ where: { id: { in: past.map((p) => p.winnerId) } }, select: { id: true, avatarUrl: true } })).map((u) => [u.id, u.avatarUrl]));
    const top = !over || (confirmed && confirmed.winnerId === scores[0]?.id) ? scores.filter((x) => x.qualified).slice(0, 3).map((x) => ({ id: x.id, name: x.name, avatarUrl: x.avatarUrl, rank: x.rank, total: x.points.total })) : [];
    return NextResponse.json({ data: {
      month, today, over, trial: month < FIRST_MONTH, judge, competes: competes(user),
      winner: confirmed ? { id: confirmed.winnerId, name: confirmed.winnerName, avatarUrl: faces.get(confirmed.winnerId) ?? null, why: confirmed.why, reason: confirmed.reason, by: confirmed.confirmedByName } : null,
      top, me: scores.find((x) => x.id === user.id) ?? null, scores: judge ? scores : null, backboneWins: own,
      past: past.map((p) => ({ month: p.id, name: p.winnerName, why: p.why, avatarUrl: faces.get(p.winnerId) ?? null })),
    } });
  } catch (e) {
    console.error('star:', (e as Error).message);
    return NextResponse.json({ error: 'Could not read the figures just now. Try again in a minute.' }, { status: 502 });
  }
}

const Body = z.object({ month: z.string().refine(isMonth), winnerId: z.string().min(1), reason: z.string().trim().max(600).default('') });

/** POST { month, winnerId, reason }: top management confirms the Star. Only then is it announced to everyone. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!STAR_JUDGES.has(user.id)) return NextResponse.json({ error: 'Only top management can confirm the Star.' }, { status: 403 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pick a person and a month.' }, { status: 400 });
  const { month, winnerId, reason } = parsed.data, title = monthTitle(month);
  let scores: StarScore[];
  try { scores = await loadStars(month, true); } catch { return NextResponse.json({ error: 'Could not read the figures just now. Try again in a minute.' }, { status: 502 }); }
  const problem = confirmProblem({ month, today: istDayKey(), winnerId, reason, scores, already: !!(await prisma.starMonth.findUnique({ where: { id: month }, select: { id: true } })) });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const w = scores.find((x) => x.id === winnerId)!;
  try {
    await prisma.starMonth.create({ data: { id: month, winnerId, winnerName: w.name, why: w.why, reason: reason || null, scores: scores as unknown as object[], confirmedById: user.id, confirmedByName: user.name } });
  } catch { return NextResponse.json({ error: 'This month already has its Star.' }, { status: 409 }); }
  const head = `Star of the Month, ${title}: ${w.name}`;
  const lines = [`Congratulations to ${w.name}, our Star of the Month for ${title}.`, `Why: ${w.why}.`, ...(reason ? [reason] : [])];
  await prisma.announcement.create({ data: { title: head, authorId: user.id, isPinned: false, reactions: {}, body: { type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) } } });
  const everyone = await prisma.user.findMany({ where: { isActive: true, id: { not: user.id } }, select: { id: true } });
  await Promise.all(everyone.map((u) => createNotification(u.id, 'ANNOUNCEMENT', head, u.id === winnerId ? 'Congratulations! See why you were chosen.' : 'See who it is and why.', '/star').catch(() => {})));
  await postBroadcast('ANNOUNCEMENT', head, lines.slice(1).join(' '), '/star');
  return NextResponse.json({ data: { ok: true } }, { status: 201 });
}
