/**
 * True on the staging site (Vercel preview deployments, e.g. the `staging` branch).
 * Staging runs on the dev database with test people, so it must never email, message or push to anyone real,
 * and never write to the company Google Drive — even if a live setting is also present in the preview environment.
 */
export const isStaging = (): boolean =>
  process.env.VERCEL_ENV === 'preview' || process.env.NEXT_PUBLIC_ENV === 'staging';

/** The site's own address: the staging branch URL on staging, otherwise the live portal (or NEXTAUTH_URL locally). */
export function siteUrl(): string {
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_BRANCH_URL) return `https://${process.env.VERCEL_BRANCH_URL}`;
  return (process.env.NEXTAUTH_URL ?? 'https://backbone-dungeon.vercel.app').replace(/\/$/, '');
}

/**
 * On staging, sign-in must stay on the staging address. If a live AUTH_URL/NEXTAUTH_URL is also present in the
 * preview environment, NextAuth would send people to the live site after signing in, so drop it and let NextAuth
 * use the request's own host (trustHost is on).
 */
export function keepStagingOnOwnHost(): void {
  if (process.env.VERCEL_ENV !== 'preview') return;
  delete process.env.AUTH_URL;
  delete process.env.NEXTAUTH_URL;
}
