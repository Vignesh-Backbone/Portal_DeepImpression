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
  const market = Object.keys(MARKET).filter((slug) => slugMatches(slug, names));
  return [
    // a client with several brand pages sees which is which
    ...market.map((slug) => ({ key: MARKET_KEY + slug, label: market.length > 1 ? `${MARKET_LABEL} · ${slug.replace(/-/g, ' ')}` : MARKET_LABEL, about: MARKET_ABOUT })),
    ...Object.entries(DASHBOARDS).filter(([, d]) => slugMatches(d.brand, names)).map(([key, d]) => ({ key, label: d.clientLabel ?? d.label, about: d.about, region: d.region })),
  ];
}
