import { prisma } from '@/lib/prisma';
import { istDayKey, addDays } from '@/lib/fun/home';
import { holidayDayKey, holidayStoredDate } from '@/lib/holidays';
import { clientSaleItems } from '@/lib/saleEventsServer';
import { guestItems, istStartOf, orderSpotlight, unpackManaged, HOLIDAY_LEAD_DAYS, SPOT_KEY, SPOT_MAX_SAVED, type SpotItem } from '@/lib/spotlight';

/** The part of the spotlight that is the same for everyone: Admin-added items and holidays in the next two weeks. */
export async function sharedSpotItems(now: Date): Promise<SpotItem[]> {
  const today = istDayKey(now);
  const [rows, holidays] = await Promise.all([
    prisma.funEntry.findMany({ where: { key: SPOT_KEY }, orderBy: { createdAt: 'desc' }, take: SPOT_MAX_SAVED * 2, select: { id: true, text: true } }),
    prisma.holiday.findMany({
      where: { date: { gte: holidayStoredDate(today), lte: holidayStoredDate(addDays(today, HOLIDAY_LEAD_DAYS)) } },
      orderBy: { date: 'asc' }, take: 3, select: { id: true, date: true, name: true, note: true },
    }),
  ]);
  return [
    ...rows.flatMap((r) => unpackManaged(r.id, r.text) ?? []),
    ...holidays.map((h): SpotItem => ({
      id: `holiday:${h.id}`, kind: 'holiday', title: h.name, at: istStartOf(holidayDayKey(h.date)).toISOString(), allDay: true,
      note: h.note || 'Company holiday', link: '/holidays',
    })),
  ];
}

/** What a client's home shows, nearest first. A failure here must never break the client's page. */
export async function clientSpotlight(now: Date, clientId?: string): Promise<SpotItem[]> {
  try {
    const [shared, sales] = await Promise.all([sharedSpotItems(now), clientId ? clientSaleItems(clientId, now) : []]);
    return orderSpotlight([...guestItems(shared), ...sales], now);
  } catch {
    return [];
  }
}
