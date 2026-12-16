/**
 * Saves the wins found in a mail or conversation (rules: winCapture.ts) on the brand's "Work for the brand" record,
 * waiting for approval, and tells the account lead and Vineeth. The brand sees one only after it is approved.
 */
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { money, teamOf } from '@/lib/clientWork';
import { istDayKey } from '@/lib/recurringSchedule';
import { acceptWins, jobFor, sameAmount } from '@/lib/winCapture';

const FOUNDER_ID = 'cmx9vaffz0000qt851pq2qa1v';

export interface WinSource {
  team: { id: string; email: string }[];
  clients: { id: string; name: string; accountLeadId: string | null }[];
  text: string; at: Date;
  /** The brand the conversation is about, when Desk knows it. */
  clientId: string | null;
  /** Who did it when the text does not say: the mail's sender. */
  byId: string | null;
  source: 'MAIL' | 'WHATSAPP' | 'CHAT'; ref: string; place: string;
}

export async function saveWins(input: unknown, a: WinSource): Promise<{ brand: string; title: string }[]> {
  const made: { brand: string; title: string }[] = [];
  for (const w of acceptWins(input, { team: a.team, brands: a.clients.map((c) => c.name), text: a.text })) {
    const client = a.clients.find((c) => (w.brand ? c.name === w.brand : c.id === a.clientId));
    if (!client) { // a real win, but no brand named: someone has to log it
      for (const to of new Set([w.doneById ?? a.byId, FOUNDER_ID])) if (to) await createNotification(to, 'SYSTEM', `Win found, brand not clear: ${money(w.amount, w.currency)}`, `${w.title}. Found in ${a.place}. Log it on the brand's page, under its wins.`, '/clients');
      continue;
    }
    if (/\binternal\b/i.test(client.name)) continue;
    const doer = await prisma.user.findFirst({ where: { id: w.doneById ?? a.byId ?? client.accountLeadId ?? FOUNDER_ID, isActive: true }, select: { id: true, name: true, department: true } });
    if (!doer) continue;
    // Told again in a later mail or chat, typed by hand, or removed by someone: never a second entry.
    const since = new Date(+a.at - 60 * 86_400_000).toISOString().slice(0, 10);
    const had = await prisma.clientWork.findMany({ where: { clientId: client.id, currency: w.currency, date: { gte: since } }, select: { amount: true } });
    if (had.some((h) => h.amount != null && sameAmount(h.amount, w.amount))) continue;
    const team = teamOf(doer.department);
    await prisma.clientWork.create({ data: {
      clientId: client.id, date: istDayKey(a.at), title: w.title, team, job: jobFor(team, `${w.title} ${w.how}`), kind: w.kind, amount: w.amount, currency: w.currency, how: w.how,
      doneById: doer.id, doneByName: doer.name ?? 'Backbone', createdById: doer.id, status: 'PENDING', source: a.source, sourceRef: a.ref,
      sourceNote: `Found by Desk in ${a.place}: "${w.evidence}"${w.confirmed ? '' : ' Not confirmed there yet: approve it once it is agreed or booked.'}`,
    } });
    made.push({ brand: client.name, title: w.title });
    for (const to of new Set([client.accountLeadId, FOUNDER_ID])) {
      if (to) await createNotification(to, 'SYSTEM', `Win to approve: ${client.name}, ${money(w.amount, w.currency)}`, `${w.title} (${doer.name ?? 'Backbone'}). The brand sees it once it is approved.`, `/clients/${client.id}?tab=value`);
    }
  }
  return made;
}
