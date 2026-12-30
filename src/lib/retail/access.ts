/**
 * Who works in Retail (Vineeth, 18 Dec 2026):
 *   - the section: admins and the Operations team (Waseem and team), plus the Warehousing team for brands Backbone ships;
 *   - the masters (brands, products, margins): Vineeth, Anju, Prejith or Waseem (Prejith added 30 Dec 2026);
 *   - approving a payout to a brand: Waseem or Anju (12 Dec 2026). Marking it paid: anyone in the section, once approved.
 * Brands see their own orders on the client dashboard (src/app/client/retail).
 */
import { NextResponse } from 'next/server';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';
import { canUseWms } from '@/lib/wms/access';

const VINEETH = 'cmx9vaffz0000qt851pq2qa1v', ANJU = 'c493nlazeaubf233ra73l5a5o', WASEEM = 'ctyoulvxxqoct8mrrpau0zcu8', PREJITH = 'cmxfm3hf80001iz2wm4l2cweo';
const MASTER_EDITORS = new Set([VINEETH, ANJU, PREJITH, WASEEM]);
const PAYOUT_APPROVERS = new Set([ANJU, WASEEM]);

export const canUseRetail = (u: Pick<AuthenticatedUser, 'role' | 'department'>) => canUseWms(u);
export const canEditMasters = (u: Pick<AuthenticatedUser, 'id'>) => MASTER_EDITORS.has(u.id);
export const canApprovePayout = (u: Pick<AuthenticatedUser, 'id'>) => PAYOUT_APPROVERS.has(u.id);

export async function requireRetail(): Promise<{ user: AuthenticatedUser; error: null } | { user: null; error: NextResponse }> {
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  if (!canUseRetail(a.user)) return { user: null, error: NextResponse.json({ error: 'Retail is for admins and the Operations team.' }, { status: 403 }) };
  return { user: a.user, error: null };
}

export const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
export class RetailError extends Error {}
