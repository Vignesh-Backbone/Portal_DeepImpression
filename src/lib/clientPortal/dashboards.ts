import { slugMatches } from '@/lib/commandCentreScope';
import { DASHBOARDS } from '@/lib/commandCentreDrive';
import { MARKET, MARKET_ABOUT, MARKET_KEY, MARKET_LABEL } from '@/lib/marketDashboard';

/** The full dashboards a client may open: those whose brand carries the client's name or one of its brand names. */
export function dashboardsFor(names: string[]): { key: string; label: string; about?: string }[] {
  const market = Object.keys(MARKET).filter((slug) => slugMatches(slug, names));
  return [
    // a client with several brand pages sees which is which
    ...market.map((slug) => ({ key: MARKET_KEY + slug, label: market.length > 1 ? `${MARKET_LABEL} · ${slug.replace(/-/g, ' ')}` : MARKET_LABEL, about: MARKET_ABOUT })),
    ...Object.entries(DASHBOARDS).filter(([, d]) => slugMatches(d.brand, names)).map(([key, d]) => ({ key, label: d.clientLabel ?? d.label, about: d.about })),
  ];
}
