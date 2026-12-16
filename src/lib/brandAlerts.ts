/**
 * What people did about the alerts on My Brands. An alert is worked out from the figures each time, so an update is kept
 * against its key (area, platform and kind, without the numbers and dates that change daily). A handled alert leaves the
 * count for QUIET_DAYS; if the figures still show the problem after that, or it turns from amber to red, it comes back.
 * Pure, so it can be tested.
 */
export const QUIET_DAYS = 3;
export type AlertStatus = 'WORKING' | 'HANDLED' | 'OPEN';

export interface AlertUpdate { key: string; tone: string; status: string; note: string; byName: string; at: Date | string }
export interface AlertState { status: AlertStatus; note: string; byName: string; at: string }

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';

export function alertKey(s: { area: string; platform: string; title: string }): string {
  const kind = s.title.toLowerCase()
    .replace(/[\d.,]+\s*%?/g, ' ')
    .replace(new RegExp(`\\b(${MONTHS})\\b`, 'g'), ' ')
    .replace(/\b(has|have|is|are)\b/g, ' ')
    .replace(/\b(product|day)s\b/g, '$1')
    .replace(/[^a-z]+/g, ' ').trim();
  return `${s.area}|${s.platform.toLowerCase()}|${kind}`.slice(0, 200);
}

/** Adds each alert's key, its latest update and whether it counts as handled. `updates` of one brand, in any order. */
export function withUpdates<T extends { area: string; platform: string; title: string; tone: string }>(signals: T[], updates: AlertUpdate[], now: Date): (T & { key: string; update: AlertState | null; handled: boolean })[] {
  const last = new Map<string, AlertUpdate>();
  for (const u of updates) { const had = last.get(u.key); if (!had || +new Date(u.at) >= +new Date(had.at)) last.set(u.key, u); }
  return signals.map((s) => {
    const key = alertKey(s), u = last.get(key);
    const worse = s.tone === 'bad' && u?.tone === 'warn';
    const handled = u?.status === 'HANDLED' && !worse && +now - +new Date(u.at) < QUIET_DAYS * 86_400_000;
    return { ...s, key, handled, update: u && u.status !== 'OPEN' ? { status: u.status as AlertStatus, note: u.note, byName: u.byName, at: new Date(u.at).toISOString() } : null };
  });
}

/** The same alert on another day: titles that differ only in their figures ("ACoS 41%..." and "ACoS 47%..."). */
export function sameAlertTitle(a: string, b: string): boolean {
  const plain = (t: string) => t.toLowerCase().replace(/[\d.,]+/g, '#').replace(/\bdays\b/g, 'day').replace(/\s+/g, ' ').trim();
  return plain(a) === plain(b);
}
