import { randomUUID } from 'node:crypto';
import type { Subscription } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getStore, saveRecord } from '@/lib/finance/store';
import { saveLedgerEntry } from '@/lib/finance/ledger';
import { emiProgress, kindOf, nextRenewalAfter } from '@/lib/finance/subscriptions';
import { istDayKey } from '@/lib/recurringSchedule';

/**
 * Regular payments: subscriptions, auto-pay (Claude, Google Workspace...), EMIs, rent, insurance.
 * Each one is a file on Drive (Finance/Recurring) with an index row in the database, like every other finance record.
 */
export type RecurringInput = {
  name: string; vendor?: string | null; category: string; amount: number; cycle: Subscription['cycle']; nextRenewal: string;
  status: Subscription['status']; autoRenew: boolean; remindDaysBefore: number; startedOn?: string | null; notes?: string | null;
  kind: string; emiTotal?: number | null; emiPaid?: number | null; paymentMethod?: string | null;
};

type Shape = Omit<RecurringInput, 'kind'> & { kind?: string | null; createdById: string };

const asRecord = (r: Shape) => ({
  name: r.name, vendor: r.vendor ?? null, category: r.category, amount: r.amount, cycle: r.cycle, nextRenewal: r.nextRenewal, status: r.status,
  autoRenew: r.autoRenew, remindDaysBefore: r.remindDaysBefore, startedOn: r.startedOn ?? null, notes: r.notes ?? null, kind: kindOf(r.kind),
  emiTotal: r.emiTotal ?? null, emiPaid: r.emiPaid ?? null, paymentMethod: r.paymentMethod ?? null, createdById: r.createdById,
});

const fileFor = (id: string, d: Shape, replaceId?: string | null) =>
  saveRecord({ type: 'RECURRING', id, day: d.nextRenewal, folder: 'Recurring', topLevel: true, data: asRecord(d), replaceId, label: `${d.name}-${id.slice(0, 6)}` });

/** An EMI that has been paid in full is over; keep its status in step with the instalment count. */
function settle<T extends { kind?: string | null; emiTotal?: number | null; emiPaid?: number | null; status: string; amount: number }>(d: T): T {
  const p = emiProgress({ kind: d.kind, amount: d.amount, emiTotal: d.emiTotal, emiPaid: d.emiPaid });
  return p?.done && d.status === 'ACTIVE' ? { ...d, status: 'ENDED' } : d;
}

export async function createRecurring(input: RecurringInput, createdById: string) {
  const id = randomUUID();
  const d = settle({ ...input, emiPaid: input.kind === 'EMI' ? (input.emiPaid ?? 0) : null, emiTotal: input.kind === 'EMI' ? input.emiTotal : null });
  const fileId = await fileFor(id, { ...d, createdById });
  try {
    return await prisma.subscription.create({ data: {
      id, name: d.name, vendor: d.vendor ?? null, category: d.category, amount: d.amount, cycle: d.cycle, nextRenewal: d.nextRenewal, status: d.status as Subscription['status'],
      autoRenew: d.autoRenew, remindDaysBefore: d.remindDaysBefore, startedOn: d.startedOn ?? null, notes: d.notes ?? null, kind: d.kind,
      emiTotal: d.emiTotal ?? null, emiPaid: d.emiPaid ?? null, paymentMethod: d.paymentMethod ?? null, fileId, createdById,
    } });
  } catch (e) { await getStore().remove(fileId).catch(() => {}); throw e; }
}

export async function updateRecurring(id: string, patch: Partial<RecurringInput>) {
  const row = await prisma.subscription.findUnique({ where: { id } });
  if (!row) return null;
  const merged = settle({ ...row, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Subscription);
  const fileId = await fileFor(id, merged, row.fileId);
  return prisma.subscription.update({ where: { id }, data: {
    name: merged.name, vendor: merged.vendor, category: merged.category, amount: merged.amount, cycle: merged.cycle, nextRenewal: merged.nextRenewal, status: merged.status,
    autoRenew: merged.autoRenew, remindDaysBefore: merged.remindDaysBefore, startedOn: merged.startedOn, notes: merged.notes, kind: merged.kind,
    emiTotal: merged.emiTotal, emiPaid: merged.emiPaid, paymentMethod: merged.paymentMethod, fileId,
    ...(patch.nextRenewal && patch.nextRenewal !== row.nextRenewal ? { remindedFor: null } : {}),
  } });
}

export async function deleteRecurring(id: string) {
  const row = await prisma.subscription.findUnique({ where: { id } });
  if (!row) return false;
  if (row.fileId) await getStore().remove(row.fileId);
  await prisma.subscription.delete({ where: { id } });
  return true;
}

/**
 * "Paid": records the payment in the ledger, moves the renewal on by one billing cycle, and counts an EMI instalment.
 * The ledger entry id is "sub:<id>:<renewal date>", so pressing it twice for the same renewal records it once.
 */
export async function markPaid(id: string, opts: { date?: string; amount?: number; userId: string }) {
  const sub = await prisma.subscription.findUnique({ where: { id } });
  if (!sub) return null;
  if (sub.status !== 'ACTIVE') throw new Error('Only an active payment can be marked paid.');

  const paidFor = sub.nextRenewal;
  await saveLedgerEntry({
    date: opts.date ?? istDayKey(), direction: 'OUT', amount: opts.amount ?? sub.amount, category: sub.category, party: sub.vendor ?? sub.name,
    note: `${sub.name} (due ${paidFor})`, method: sub.paymentMethod ?? null, source: 'RECURRING', refId: sub.id, createdById: sub.createdById,
  }, `sub:${sub.id}:${paidFor}`);

  const paid = kindOf(sub.kind) === 'EMI' ? (sub.emiPaid ?? 0) + 1 : sub.emiPaid;
  return updateRecurring(id, { nextRenewal: nextRenewalAfter(paidFor, sub.cycle), emiPaid: paid });
}
