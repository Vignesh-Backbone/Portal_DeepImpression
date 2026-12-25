/**
 * Counting every bank line once. No database here.
 *
 * The same statement can arrive twice: from two people, for overlapping dates, or under two names for one account
 * ("HDFC" and "HDFC ••0464"). A bank line is told apart by its date, its amounts and the balance after it: two
 * different lines cannot share all of those, so a line that matches one already in the Desk is that same line.
 */
export interface OnceLine { account: string; date: string; withdrawal: number; deposit: number; balance: number | null }

export const lineKey = (l: Omit<OnceLine, 'account'>) => (l.balance == null ? null : `${l.date}|${l.withdrawal}|${l.deposit}|${l.balance}`);

/**
 * Which account already in the Desk these new lines belong to, if any: the one sharing the most lines with them.
 * Three shared lines settle it; fewer do when they are every line that account has in those dates.
 */
export function sameAccount(existing: OnceLine[], incoming: Omit<OnceLine, 'account'>[]): string | null {
  const mine = new Set(incoming.map(lineKey).filter((k): k is string => !!k));
  const hits = new Map<string, number>(), all = new Map<string, number>();
  for (const e of existing) {
    all.set(e.account, (all.get(e.account) ?? 0) + 1);
    const k = lineKey(e);
    if (k && mine.has(k)) hits.set(e.account, (hits.get(e.account) ?? 0) + 1);
  }
  const best = [...hits.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  return best[1] >= 3 || best[1] === all.get(best[0]) ? best[0] : null;
}

/**
 * The safety net when reading: if the same line sits under two account names, it is kept once, under the account
 * that holds more lines. Returns what was kept and how many repeats were left out.
 */
export function dropRepeats<T extends OnceLine>(lines: T[]): { lines: T[]; dropped: number; accounts: string[] } {
  const size = new Map<string, number>();
  for (const l of lines) size.set(l.account, (size.get(l.account) ?? 0) + 1);
  const keep = new Map<string, string>(); // line → the account that keeps it
  for (const l of lines) {
    const k = lineKey(l);
    if (!k) continue;
    const cur = keep.get(k);
    if (!cur || (cur !== l.account && (size.get(l.account) ?? 0) > (size.get(cur) ?? 0))) keep.set(k, l.account);
  }
  const out: T[] = [], lost = new Set<string>();
  for (const l of lines) {
    const k = lineKey(l);
    if (k && keep.get(k) !== l.account) { lost.add(l.account); continue; }
    out.push(l);
  }
  return { lines: out, dropped: lines.length - out.length, accounts: [...lost].sort() };
}
