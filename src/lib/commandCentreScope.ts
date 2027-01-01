/** Which Command Centre brands a set of client names covers. No database here, so it can be tested on its own. See commandCentreAccess.ts. */
import { isPrivateBrand } from '@/lib/marketDashboard';

export type Scope = { all: true } | { all: false; names: string[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The names a client goes by: its own, each part of a joint name ("BSY & Malano"), and its brands. */
export function clientNames(c: { name: string; brands?: unknown }): string[] {
  const brands = Array.isArray(c.brands) ? c.brands.map((b) => (b as { name?: unknown } | null)?.name).filter((n): n is string => typeof n === 'string') : [];
  const all = [c.name, ...c.name.split(/&|,|\/|\band\b/i), ...brands].map(norm).filter((n) => n.length >= 3);
  return [...new Set(all)];
}

/** Brand files that go by another name than the client's: Arabgraph is the parent company of Exint and Kyont. */
const ALSO: Record<string, string[]> = { arabgraph: ['exint', 'kyont'] };

/** True when the brand's file name starts with one of the names, or has it as a whole word. */
export function slugMatches(slug: string, names: string[]): boolean {
  const whole = norm(slug), words = slug.split('-').map(norm);
  return names.some((n) => whole.startsWith(n) || words.includes(n) || (ALSO[whole] ?? []).includes(n));
}

/** A private page's brand (HAMMER) is nobody's here, whatever they otherwise see: it has its own address and its own list of people. */
export const canSee = (scope: Scope, slug: string) => !isPrivateBrand(slug) && (scope.all || slugMatches(slug, scope.names));

