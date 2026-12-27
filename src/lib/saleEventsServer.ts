import { prisma } from '@/lib/prisma';
import { seesTeamTasks } from '@/lib/seesAll';
import {
  clientSaleNote, onPlatform, openSales, platformNames, saleCounts, saleMarkKey, saleNote, salePhase, saleSpotItem, unpackMark, unpackSale,
  SALE_KEY, SALE_MAX_SAVED, type BrandStatus, type Mark, type SaleCounts, type SaleEvent,
} from '@/lib/saleEvents';
import type { SpotItem } from '@/lib/spotlight';

/** The leads: they announce a sale, see every brand's status and may mark any brand. Admins, Arun, Anju and Waseem. */
export const isSaleLead = (u: { id: string; role: string }) => seesTeamTasks(u);

export interface SaleView extends SaleEvent { brands: BrandStatus[]; counts: SaleCounts; phase: 'upcoming' | 'live' }

export async function storedSales(): Promise<SaleEvent[]> {
  const rows = await prisma.funEntry.findMany({ where: { key: SALE_KEY }, orderBy: { createdAt: 'desc' }, take: SALE_MAX_SAVED * 2, select: { id: true, text: true } });
  return rows.flatMap((r) => unpackSale(r.id, r.text) ?? []);
}

/** The brands a sale is tracked for: active clients with an active KAM (the same set the monthly plan tasks use). */
async function trackedBrands() {
  const clients = await prisma.client.findMany({
    where: { status: 'ACTIVE', accountLeadId: { not: null }, NOT: { name: { contains: 'Backbone Internal' } } },
    select: { id: true, name: true, accounts: true, accountLeadId: true, accountLead: { select: { name: true, isActive: true } } },
    orderBy: { name: 'asc' },
  });
  return clients.filter((c) => c.accountLead?.isActive);
}

/**
 * The running and coming sales with each brand's status, as this person may see them: a lead gets every brand, a
 * KAM their own brands, anyone else the event alone.
 */
export async function saleViews(user: { id: string; role: string }, now: Date): Promise<SaleView[]> {
  const events = openSales(await storedSales(), now);
  if (events.length === 0) return [];
  const lead = isSaleLead(user);
  const [brands, markRows] = await Promise.all([
    trackedBrands(),
    prisma.funEntry.findMany({ where: { key: { in: events.map((e) => saleMarkKey(e.id)) } }, orderBy: { createdAt: 'asc' }, take: 5000, select: { key: true, userId: true, text: true, createdAt: true } }),
  ]);
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(markRows.map((m) => m.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));

  return events.map((e) => {
    const marks = new Map<string, Mark>();
    for (const r of markRows) {
      if (r.key !== saleMarkKey(e.id)) continue;
      const m = unpackMark(r.text);
      if (m) marks.set(`${m.clientId}:${m.kind}`, { at: r.createdAt.toISOString(), by: names.get(r.userId) ?? 'Someone', ...(m.link ? { link: m.link } : {}) });
    }
    const rows: BrandStatus[] = brands
      .filter((c) => onPlatform(e.platform, platformNames(c.accounts)) && (lead || c.accountLeadId === user.id))
      .map((c) => ({
        clientId: c.id, name: c.name, kam: c.accountLead?.name ?? '', canMark: true,
        plan: marks.get(`${c.id}:plan`) ?? null, deals: marks.get(`${c.id}:deals`) ?? null, skip: marks.get(`${c.id}:skip`) ?? null,
      }));
    return { ...e, brands: rows, counts: saleCounts(rows), phase: salePhase(e, now) === 'upcoming' ? 'upcoming' : 'live' };
  });
}

/** The sales as spotlight items for this person, each with the line that says what they still owe. */
export async function saleSpotItems(user: { id: string; role: string }, now: Date): Promise<SpotItem[]> {
  const lead = isSaleLead(user);
  return (await saleViews(user, now)).map((v) => saleSpotItem(v, now, saleNote(v, v.counts, !lead, now), '/sale-events'));
}

/** May this person mark this brand for this sale? Its KAM or a lead, and only while the sale is open. */
export async function markTarget(user: { id: string; role: string }, eventId: string, clientId: string, now: Date): Promise<{ event: SaleEvent; brand: string } | null> {
  const row = await prisma.funEntry.findFirst({ where: { id: eventId, key: SALE_KEY }, select: { id: true, text: true } });
  const event = row ? unpackSale(row.id, row.text) : null;
  if (!event || openSales([event], now).length === 0) return null;
  const c = await prisma.client.findFirst({ where: { id: clientId, status: 'ACTIVE' }, select: { name: true, accountLeadId: true } });
  if (!c || (!isSaleLead(user) && c.accountLeadId !== user.id)) return null;
  return { event, brand: c.name };
}

/** Each KAM and the brands of theirs a sale covers: who to tell when a sale is announced. */
export async function kamsFor(e: Pick<SaleEvent, 'platform'>): Promise<Map<string, string[]>> {
  const byKam = new Map<string, string[]>();
  for (const c of await trackedBrands()) {
    if (!c.accountLeadId || !onPlatform(e.platform, platformNames(c.accounts))) continue;
    byKam.set(c.accountLeadId, [...(byKam.get(c.accountLeadId) ?? []), c.name]);
  }
  return byKam;
}

/**
 * The sales a brand is reminded of on its own portal: only those a lead marked for clients, only for a brand on
 * that platform, and never anything about other brands. A failure here must never break the client's page.
 */
export async function clientSaleItems(clientId: string, now: Date): Promise<SpotItem[]> {
  try {
    const events = openSales(await storedSales(), now).filter((e) => e.clients);
    if (events.length === 0) return [];
    const c = await prisma.client.findUnique({ where: { id: clientId }, select: { accounts: true, status: true } });
    if (!c || c.status !== 'ACTIVE') return [];
    const skipped = new Set((await prisma.funEntry.findMany({ where: { key: { in: events.map((e) => saleMarkKey(e.id)) } }, take: 5000, select: { key: true, text: true } }))
      .filter((r) => { const m = unpackMark(r.text); return m?.clientId === clientId && m.kind === 'skip'; }).map((r) => r.key));
    return events
      .filter((e) => onPlatform(e.platform, platformNames(c.accounts)) && !skipped.has(saleMarkKey(e.id)))
      .map((e) => saleSpotItem(e, now, clientSaleNote(e, now)));
  } catch {
    return [];
  }
}
