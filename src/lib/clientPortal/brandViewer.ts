/**
 * A brand login of a private brand (HAMMER): someone at the brand, signed in to the client side. It has no client
 * record, so clientViewer refuses it everywhere; the two places that serve it ask here instead.
 */
import { auth } from '@/lib/auth';
import { MARKET } from '@/lib/marketDashboard';
import { brandOfLoginId } from '@/lib/nonClients';

export interface BrandViewer { slug: string; label: string; logo: string | null; name: string; email: string }

export async function brandViewer(): Promise<BrandViewer | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const session = (await auth()) as any;
  const c = session?.client as { id?: string; clientId?: string; name?: string; email?: string } | undefined;
  // the session callback has already checked the login is still active and still this brand's
  const slug = c?.id ? brandOfLoginId(c.clientId) : null;
  return slug ? { slug, label: MARKET[slug].label, logo: MARKET[slug].logo ?? null, name: c?.name ?? '', email: c?.email ?? '' } : null;
}
