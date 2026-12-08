import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { canUseWms } from '@/lib/wms/access';

/** Does the signed-in person get the Warehouse section? (For the sidebar.) */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  return NextResponse.json({ data: { allowed: canUseWms(user) } });
}
