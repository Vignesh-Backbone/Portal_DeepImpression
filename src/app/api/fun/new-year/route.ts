import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import {
  ANON, festiveState, festiveYear, resolutionKey, suggestionKey, unpackResolutions, SUGGESTION_AREAS,
} from '@/lib/fun/festive';

/**
 * Everything the New Year page needs in one request: my resolutions, the team wall (only what people chose to
 * share), the notes I sent to Backbone, and for an Admin every note from the team.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;

  const now = new Date();
  const year = festiveYear(now);
  const [resRows, sugRows, people] = await Promise.all([
    prisma.funEntry.findMany({ where: { key: resolutionKey(year) }, orderBy: { updatedAt: 'desc' }, select: { userId: true, text: true } }),
    prisma.funEntry.findMany({ where: { key: suggestionKey(year) }, orderBy: { createdAt: 'desc' }, select: { id: true, userId: true, choice: true, text: true, createdAt: true } }),
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, avatarUrl: true, nonEmployee: true } }),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));

  // Newest row wins if a person ever ends up with two
  const lists = new Map<string, ReturnType<typeof unpackResolutions>>();
  for (const r of resRows) if (!lists.has(r.userId)) lists.set(r.userId, unpackResolutions(r.text));

  const wall = [...lists.entries()]
    .filter(([id]) => id !== user.id && byId.has(id))
    .map(([id, items]) => ({ userId: id, name: byId.get(id)!.name, avatarUrl: byId.get(id)!.avatarUrl, items: items.filter((i) => i.shared).map((i) => ({ text: i.text, done: i.done })) }))
    .filter((w) => w.items.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const area = (c: number | null) => SUGGESTION_AREAS[c ?? -1] ?? SUGGESTION_AREAS[SUGGESTION_AREAS.length - 1];
  const isAdmin = user.role === 'ADMIN';

  return NextResponse.json({
    data: {
      year,
      open: festiveState(now) !== null,
      mine: lists.get(user.id) ?? [],
      wall,
      written: [...lists.entries()].filter(([id, items]) => byId.has(id) && items.length > 0).length,
      teamSize: people.filter((p) => !p.nonEmployee).length,
      mySuggestions: sugRows.filter((s) => s.userId === user.id).map((s) => ({ id: s.id, area: area(s.choice), text: s.text ?? '', createdAt: s.createdAt })),
      suggestionCount: sugRows.length,
      isAdmin,
      // A note sent without a name was stored without one, so nobody, an Admin included, can tell who wrote it
      allSuggestions: isAdmin
        ? sugRows.map((s) => ({ id: s.id, area: area(s.choice), text: s.text ?? '', createdAt: s.createdAt, name: s.userId === ANON ? null : byId.get(s.userId)?.name ?? 'Former teammate' }))
        : null,
    },
  });
}
