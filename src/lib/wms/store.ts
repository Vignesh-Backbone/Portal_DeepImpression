/** WMS database work. Stock is always worked out from the ledger (WmsMove), never kept as a running number. */
import { prisma } from '@/lib/prisma';
import { docNumber, shortfall, type Delta, type Level } from '@/lib/wms/rules';

export class WmsError extends Error {}

/** Good and damaged stock per SKU for one client. */
export async function levelsOf(clientId: string): Promise<Map<string, Level>> {
  const rows = await prisma.wmsMove.groupBy({ by: ['skuId'], where: { clientId }, _sum: { good: true, damaged: true } });
  return new Map(rows.map((r) => [r.skuId, { good: r._sum.good ?? 0, damaged: r._sum.damaged ?? 0 }]));
}

/** The client's SKUs for these ids, or an error naming what is wrong. */
export async function skusFor(clientId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const skus = await prisma.wmsSku.findMany({ where: { clientId, id: { in: unique } }, select: { id: true, sku: true, name: true } });
  if (skus.length !== unique.length) throw new WmsError('One of the SKUs does not belong to this client.');
  return new Map(skus.map((s) => [s.id, s]));
}

export async function assertInStock(clientId: string, deltas: Delta[]) {
  const short = shortfall(await levelsOf(clientId), deltas);
  if (!short) return;
  const sku = await prisma.wmsSku.findUnique({ where: { id: short.skuId }, select: { sku: true } });
  throw new WmsError(`Not enough ${short.kind} stock of ${sku?.sku ?? 'that SKU'}: ${short.have} on hand, ${short.need} asked for.`);
}

/** The next free document number this month. Tries the following numbers if two people save at the same moment. */
export async function nextNumber(prefix: 'IN' | 'OUT', now = new Date()): Promise<string> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const count = prefix === 'IN' ? await prisma.wmsInward.count({ where: { createdAt: { gte: from } } }) : await prisma.wmsOutward.count({ where: { createdAt: { gte: from } } });
  for (let i = 0; i < 20; i++) {
    const number = docNumber(prefix, now, count + i);
    const taken = prefix === 'IN' ? await prisma.wmsInward.findFirst({ where: { number }, select: { id: true } }) : await prisma.wmsOutward.findFirst({ where: { number }, select: { id: true } });
    if (!taken) return number;
  }
  throw new WmsError('Could not make a document number. Try again.');
}

export async function clientExists(clientId: string) {
  return !!(await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } }));
}
