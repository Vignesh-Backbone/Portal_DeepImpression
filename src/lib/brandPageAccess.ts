/**
 * Who is asking for a private brand's page (HAMMER), on either side: one of the people the page names, signed in to
 * Desk, or one of the brand's own logins on the client side. Anyone else is null, and the routes answer as for an
 * address that does not exist.
 */
import { requireAuth } from '@/lib/requireAuth';
import { brandViewer } from '@/lib/clientPortal/brandViewer';
import { MARKET, PRIVATE_PATH, isPrivateBrand, mayOpenPrivate } from '@/lib/marketDashboard';
import { brandExtraPaths, brandPagePath } from '@/lib/nonClients';

export interface BrandPerson { name: string; label: string; logo: string | null; dashboard: string; prices: string; reco: string; pnl: string }

export async function brandPerson(slug: string, side: 'staff' | 'brand'): Promise<BrandPerson | null> {
  if (!Object.hasOwn(MARKET, slug) || !isPrivateBrand(slug)) return null;
  const m = MARKET[slug];
  const page = (name: string, dashboard: string): BrandPerson => ({ name, label: m.label, logo: m.logo ?? null, dashboard, ...brandExtraPaths(dashboard) });
  if (side === 'brand') {
    const v = await brandViewer();
    return v && v.slug === slug ? page(`${v.name || v.email} (brand login)`, brandPagePath(slug)) : null;
  }
  const { user, error } = await requireAuth();
  if (error || user.viewingAs || !mayOpenPrivate(slug, user.id)) return null;
  return page(user.name || 'Backbone', `${PRIVATE_PATH}${encodeURIComponent(slug)}`);
}
