import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { pullOrders } from '@/lib/wms/orderPull';

export const maxDuration = 60;

/**
 * GET /api/cron/order-pull
 *
 * Every morning at 08:30 India time (vercel.json): pulls the Website orders Shiprocket shipped into the warehouse's
 * Daily dispatch as drafts. Takes no stock: the warehouse team confirms each day. Same auth as the other cron routes.
 */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  try { return NextResponse.json(await pullOrders('Shiprocket (automatic)')); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
}
