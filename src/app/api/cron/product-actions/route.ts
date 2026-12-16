import { NextRequest, NextResponse } from 'next/server';
import { cronUnauthorized } from '@/lib/cronAuth';
import { syncProductActionTasks } from '@/lib/productActionTasks';

export const maxDuration = 120;

/** GET /api/cron/product-actions: 10:30 India time (vercel.json), after the 9 am figures. Brings the product-action tasks up to date. */
export async function GET(req: NextRequest) {
  const denied = cronUnauthorized(req);
  if (denied) return denied;
  return NextResponse.json(await syncProductActionTasks());
}
