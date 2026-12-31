/**
 * When each Blinkit product last reached each feeder warehouse, from the PO tracker: the latest GRN date among the POs
 * for that warehouse that carry the product. The market dashboard puts it beside the stock, and with a shelf life it
 * gives an estimated expiry (Vineeth, 31 Dec 2026). Blinkit's own reports carry no expiry or batch.
 *
 * It is an estimate of the newest stock: a PO's GRN is taken for every product on that PO, as the tracker holds the
 * GRN per invoice and not per product.
 */
import { prisma } from '@/lib/prisma';
import { invoicesOf } from './server';
import { stockKey } from '@/lib/blinkitRaw';

export async function lastReceived(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pos = await prisma.flipkartPo.findMany({ where: { platform: 'BLINKIT', cancelledAt: null }, orderBy: { poDate: 'desc' }, take: 1500 });
  for (const p of pos) {
    const day = invoicesOf(p).map((i) => i.grn?.date ?? '').sort().pop();
    if (!day || !p.location) continue;
    for (const l of (Array.isArray(p.lines) ? p.lines : []) as { sku?: unknown }[]) {
      const k = stockKey(l?.sku, p.location);
      if (k && day > (out.get(k) ?? '')) out.set(k, day);
    }
  }
  return out;
}
