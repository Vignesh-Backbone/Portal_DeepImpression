/** Pulls the last days' shipped orders from Shiprocket into the warehouse drafts. Used by the morning cron and the "Pull now" button. */
import { istDayKey } from '@/lib/recurringSchedule';
import { poolSettings } from '@/lib/wms/poolSheet';
import { addOrderDrafts } from '@/lib/wms/poolStore';
import { shiprocketReady, shiprocketShipped } from '@/lib/wms/shiprocket';

/** Orders created in the last 10 days: an order picked up a few days after it was placed is still caught. */
export async function pullOrders(by: string): Promise<{ shiprocket: { orders: number; added: number } | { skipped: string } }> {
  if (!(await poolSettings()).sheetId) return { shiprocket: { skipped: 'The warehouse database is not set up.' } };
  if (!shiprocketReady()) return { shiprocket: { skipped: 'Shiprocket is not connected yet.' } };
  const to = istDayKey(new Date()), from = istDayKey(new Date(Date.now() - 10 * 86_400_000));
  const { lines, orders } = await shiprocketShipped(from, to);
  const r = await addOrderDrafts(by, lines);
  return { shiprocket: { orders, added: r.orders } };
}
