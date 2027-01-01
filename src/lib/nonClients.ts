/**
 * Non-client brands: brands Backbone builds dashboards for and does nothing else for (no KAM work, tasks or cases).
 * They have their own section in Desk, "Non-client dashboards", beside "Client dashboards" (Vineeth, 1 Jan 2027:
 * "Let Hammer be the first Non Client and Bharatroots also can be moved there").
 *
 *   A private brand (HAMMER): a page in MARKET with `onlyFor`. It has no client record, so its brand logins are kept
 *   under a made-up client id, "brand:<slug>". Only the people the page names may open it or manage its logins.
 *   A dashboards-only client (Bharat Roots): a client record that holds its published reports and logins. It is
 *   listed here and left off "Client dashboards"; who may see it is unchanged.
 *
 * No database here, so it can be tested on its own.
 */
import { MARKET, mayOpenPrivate } from '@/lib/marketDashboard';

const PREFIX = 'brand:';
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The id a private brand's logins are kept under (ClientUser.clientId). There is no client with this id. */
export const brandLoginId = (slug: string) => `${PREFIX}${slug}`;
/** Is this a made-up brand id (never a client's)? */
export const isBrandLoginId = (id: string | null | undefined) => !!id && id.startsWith(PREFIX);
/** The private brand a login id stands for; null for a client's id, and for a brand that is not (or no longer) private. */
export function brandOfLoginId(id: string | null | undefined): string | null {
  if (!isBrandLoginId(id)) return null;
  const slug = (id as string).slice(PREFIX.length);
  return Object.hasOwn(MARKET, slug) && MARKET[slug].onlyFor?.length ? slug : null;
}
/** Who may add, invite and switch off a private brand's logins: the people its page names, nobody else (not even an admin). */
export const mayManageBrandLogins = (slug: string, userId: string | null | undefined) => mayOpenPrivate(slug, userId);

/** Clients that are dashboards-only brands, by name: shown under "Non-client dashboards", not "Client dashboards". */
export const NON_CLIENT_NAMES = ['Bharat Roots'];
export const isNonClientName = (name: string | null | undefined) => { const me = norm(name ?? ''); return !!me && NON_CLIENT_NAMES.some((n) => norm(n) === me); };

/** Where a brand login opens its dashboard (inside the client side, the only part a brand login can reach). */
export const brandPagePath = (slug: string) => `/api/client/brand/${encodeURIComponent(slug)}`;
/** A private brand's own pages beside its dashboard: where its team fills prices, and its account reconciliation. */
export const brandExtraPaths = (dashboard: string) => ({ prices: `${dashboard}/prices`, reco: `${dashboard}/reco`, pnl: `${dashboard}/pnl` });
