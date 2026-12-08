/**
 * WhatsApp and mail counts per person per hour, from the n8n "Portal activity feed" workflow, which reads the
 * Mail Log sheet. Only counts arrive here, never message text. Nothing is stored in the database.
 */
export interface ActivityFeed {
  whatsapp: { name: string; hours: Record<string, number> }[];
  mail: { email: string; hours: Record<string, number> }[];
}

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; feed: ActivityFeed }>();

/** `null` when the feed is not set up (ACTIVITY_FEED_URL missing); throws when it is set up but did not answer. */
export async function loadActivityFeed(date: string): Promise<ActivityFeed | null> {
  const url = (process.env.ACTIVITY_FEED_URL ?? '').trim();
  if (!url) return null;
  const hit = cache.get(date);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.feed;
  const res = await fetch(`${url}?from=${date}&to=${date}`, { signal: AbortSignal.timeout(25_000), cache: 'no-store' });
  if (!res.ok) throw new Error(`The activity feed answered ${res.status}.`);
  const j = (await res.json()) as Partial<ActivityFeed>;
  const feed: ActivityFeed = { whatsapp: Array.isArray(j.whatsapp) ? j.whatsapp : [], mail: Array.isArray(j.mail) ? j.mail : [] };
  cache.set(date, { at: Date.now(), feed });
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return feed;
}
