/** Pulls the last days' shipped orders from Shiprocket into the warehouse drafts. Used by the morning cron and the "Pull now" button. */
import { istDayKey } from '@/lib/recurringSchedule';
import { poolSettings } from '@/lib/wms/poolSheet';
import { addOrderDrafts } from '@/lib/wms/poolStore';
import { shiprocketReady, shiprocketShipped } from '@/lib/wms/shiprocket';

/**
 * Orders created in the last 15 days: an order picked up a few days after it was placed is still caught, and the
 * courier status of the orders already pulled is brought up to date (delivered, returned...).
 */
export async function pullOrders(by: string): Promise<{ shiprocket: { orders: number; added: number; updated: number; leftOut: number } | { skipped: string } }> {
  const settings = await poolSettings();
  if (!settings.sheetId) return { shiprocket: { skipped: 'The warehouse database is not set up.' } };
  if (!shiprocketReady()) return { shiprocket: { skipped: 'Shiprocket is not connected yet.' } };
  const to = istDayKey(new Date()), from = istDayKey(new Date(Date.now() - 15 * 86_400_000));
  const { lines, states, orders } = await shiprocketShipped(from, to);
  const r = await addOrderDrafts(by, lines, states, settings.pickups);
  return { shiprocket: { orders, added: r.orders, updated: r.updated, leftOut: r.leftOut } };
}
