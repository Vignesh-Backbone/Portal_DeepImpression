import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';

/**
 * GET /api/search?q=… — the extra things the search box (⌘K) looks through, besides tasks and people:
 * clients, announcements and wiki pages. Titles/names only (bodies are rich-text JSON). Signed-in staff only.
 */
export async function GET(req: NextRequest) {
  const { error } = await requireAuth();
  if (error) return error;

  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json({ data: { clients: [], announcements: [], wiki: [] } });
  const has = { contains: q, mode: 'insensitive' as const };

  const [clients, announcements, wiki] = await Promise.all([
    prisma.client.findMany({
      where:   { OR: [{ name: has }, { industry: has }, { contactName: has }, { website: has }] },
      select:  { id: true, name: true, industry: true, status: true },
      orderBy: { name: 'asc' },
      take:    5,
    }),
    prisma.announcement.findMany({
      where:   { title: has },
      select:  { id: true, title: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take:    5,
    }),
    prisma.wikiPage.findMany({
      where:   { OR: [{ title: has }, { category: has }] },
      select:  { id: true, title: true, category: true },
      orderBy: { updatedAt: 'desc' },
      take:    5,
    }),
  ]);

  return NextResponse.json({ data: { clients, announcements, wiki } });
}
