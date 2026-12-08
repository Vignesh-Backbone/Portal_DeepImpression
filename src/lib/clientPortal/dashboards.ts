import { slugMatches } from '@/lib/commandCentreScope';
import { DASHBOARDS } from '@/lib/commandCentreDrive';

/** The full dashboards a client may open: those whose brand carries the client's name or one of its brand names. */
export function dashboardsFor(names: string[]): { key: string; label: string }[] {
  return Object.entries(DASHBOARDS).filter(([, d]) => slugMatches(d.brand, names)).map(([key, d]) => ({ key, label: d.clientLabel ?? d.label }));
}
