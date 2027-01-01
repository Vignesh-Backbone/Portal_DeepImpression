import { slugMatches } from '@/lib/commandCentreScope';
import { DASHBOARDS } from '@/lib/commandCentreDrive';
import { MARKET, MARKET_ABOUT, MARKET_KEY, MARKET_LABEL } from '@/lib/marketDashboard';

/** Countries in the order a client sees them, then the pages with no country. */
export function byRegion<T extends { region?: string }>(list: T[]): { region: string | null; items: T[] }[] {
  const order: (string | null)[] = [];
  for (const d of list) if (!order.includes(d.region ?? null)) order.push(d.region ?? null);
  return order.sort((a, b) => (a === null ? 1 : b === null ? -1 : 0)).map((region) => ({ region, items: list.filter((d) => (d.region ?? null) === region) }));
}

/** The full dashboards a client may open: those whose brand carries the client's name or one of its brand names. */
export function dashboardsFor(names: string[]): { key: string; label: string; about?: string; region?: string }[] {
  // a private page is no client's: a client that happens to share its name does not get it
  const market = Object.keys(MARKET).filter((slug) => !MARKET[slug].onlyFor && slugMatches(slug, names));
  return [
    // a client with several brand pages sees which is which
    ...market.map((slug) => ({ key: MARKET_KEY + slug, label: market.length > 1 ? `${MARKET_LABEL} · ${MARKET[slug].label}` : MARKET_LABEL, about: MARKET_ABOUT, ...(MARKET[slug].region ? { region: MARKET[slug].region } : {}) })),
    ...Object.entries(DASHBOARDS).filter(([, d]) => slugMatches(d.brand, names)).map(([key, d]) => ({ key, label: d.clientLabel ?? d.label, about: d.about, region: d.region })),
  ];
}

/** Does the client sell to Flipkart Minutes on purchase orders? Its logins then get the Orders page even before the first PO. */
export const sellsOnPos = (names: string[]) => Object.keys(MARKET).some((slug) => !MARKET[slug].onlyFor && slugMatches(slug, names) && MARKET[slug].platforms.includes('Flipkart Minutes'));

/** The country a brand's daily figures are for, from their currency. */
const CURRENCY_REGION: Record<string, string> = { INR: 'India', AED: 'UAE', SAR: 'KSA' };
export const regionOfCurrency = (currency?: string | null) => (currency ? CURRENCY_REGION[currency.toUpperCase()] ?? null : null);

/**
 * What a login limited to some countries may see. No limit (empty list): everything. With a limit: only the pages and
 * figures of those countries; anything whose country is not known is left out, so a limit never shows too much.
 */
export function inRegions<T extends { region?: string | null }>(list: T[], regions: string[]): T[] {
  if (!regions.length) return list;
  return list.filter((d) => !!d.region && regions.includes(d.region));
}

/** The countries a client's dashboards cover ("India", "UAE"): the choices for limiting one of its logins. */
export function regionsOf(names: string[]): string[] {
  return [...new Set(dashboardsFor(names).map((d) => d.region).filter((r): r is string => !!r))];
}
