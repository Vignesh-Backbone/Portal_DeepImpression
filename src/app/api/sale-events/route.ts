import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/requireAuth';
import { createNotification } from '@/lib/notifications';
import { istDayKey } from '@/lib/fun/home';
import { isSaleLead, kamsFor, saleViews, storedSales } from '@/lib/saleEventsServer';
import { buildSale, openSales, packSale, saleMarkKey, SALE_KEY, SALE_MAX_SAVED, SALE_NOTE_MAX, SALE_TITLE_MAX } from '@/lib/saleEvents';

/** The running and coming sale events with each brand's status, as far as this person may see them. */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  const lead = isSaleLead(user);
  return NextResponse.json({ data: { events: await saleViews(user, new Date()), isLead: lead, canManage: lead && !user.viewingAs } });
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  title: z.string().trim().min(2).max(SALE_TITLE_MAX * 2),
  platform: z.string().trim().max(40).optional(),
  start: day,
  end: day.nullish().or(z.literal('')),
  planDue: day.nullish().or(z.literal('')),
  dealsDue: day.nullish().or(z.literal('')),
  note: z.string().max(SALE_NOTE_MAX * 2).nullish(),
  clients: z.boolean().optional(),
});

/** A lead announces a sale event. Each KAM with a brand on that platform is told in Desk. */
export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!isSaleLead(user) || user.viewingAs) return NextResponse.json({ error: 'Only the leads can add a sale event.' }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Give the sale a name and its first day.' }, { status: 400 });
  const event = buildSale(parsed.data);
  if (!event) return NextResponse.json({ error: 'Check the dates: the sale must end on or after its first day, and the due days cannot be after the sale ends.' }, { status: 400 });
  const now = new Date();
  if (event.end < istDayKey(now)) return NextResponse.json({ error: 'That sale has already ended.' }, { status: 400 });

  const all = await storedSales();
  if (all.length >= SALE_MAX_SAVED) {
    // Clear the sales that are over (and their marks) before refusing
    const open = new Set(openSales(all, now).map((e) => e.id));
    const gone = all.filter((e) => !open.has(e.id)).map((e) => e.id);
    if (gone.length === 0) return NextResponse.json({ error: `Desk holds ${SALE_MAX_SAVED} sale events. Remove one first.` }, { status: 400 });
    await prisma.funEntry.deleteMany({ where: { OR: [{ id: { in: gone } }, { key: { in: gone.map(saleMarkKey) } }] } });
  }
  const row = await prisma.funEntry.create({ data: { key: SALE_KEY, userId: user.id, text: packSale(event) }, select: { id: true } });

  const kams = await kamsFor(event);
  const when = new Date(`${event.planDue}T00:00:00+05:30`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  await Promise.all([...kams].filter(([kam]) => kam !== user.id).map(([kam, brands]) => createNotification(
    kam, 'SYSTEM', `${event.title}: submit your event plans`,
    `Close the deals and deal prices and submit the event plan for ${brands.join(', ')}. Plans are due ${when}.`, '/sale-events',
  )));
  return NextResponse.json({ data: { id: row.id, told: kams.size } });
}

/** A lead removes a sale event, with every mark made for it. */
export async function DELETE(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (!isSaleLead(user) || user.viewingAs) return NextResponse.json({ error: 'Only the leads can remove a sale event.' }, { status: 403 });
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const row = id ? await prisma.funEntry.findFirst({ where: { id, key: SALE_KEY }, select: { id: true } }) : null;
  if (!row) return NextResponse.json({ error: 'That sale event is no longer there.' }, { status: 404 });
  await prisma.funEntry.deleteMany({ where: { OR: [{ id: row.id }, { key: saleMarkKey(row.id) }] } });
  return NextResponse.json({ data: { ok: true } });
}
