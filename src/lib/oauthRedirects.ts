// Which redirect addresses an app may register. Claude's connector is always allowed; anything else has to
// be added on purpose with OAUTH_ALLOWED_REDIRECT_HOSTS. Pure, so it is easy to test.

const DEFAULT_HOSTS = ['claude.ai', 'claude.com'];

export function allowedHosts(env: string | undefined = process.env.OAUTH_ALLOWED_REDIRECT_HOSTS): string[] {
  const extra = (env ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  return [...DEFAULT_HOSTS, ...extra];
}

export function isAllowedRedirect(uri: string, hosts = allowedHosts(), allowLocal = process.env.OAUTH_ALLOW_LOCALHOST === 'true'): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.username || u.password || u.hash) return false; // no credentials in the address, no fragments

  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (local) return allowLocal && (u.protocol === 'http:' || u.protocol === 'https:');

  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  // exact host, or a subdomain of an allowed host (so "x.claude.ai" works but "evilclaude.ai" does not)
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}
