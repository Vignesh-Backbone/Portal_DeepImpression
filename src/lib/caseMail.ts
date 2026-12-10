/**
 * Reads marketplace case IDs out of the mails the Ops team copy to info@backboneindia.com: the daily work summaries
 * and the marketplace's own case mails. Pure: no database, no Gmail. The sync (caseMailSync.ts) stores what it finds.
 *
 * What counts: Amazon case numbers (11 digits) and ticket numbers with "case", "ticket", "claim" or "dispute" just
 * before them; Flipkart case IDs (IN + 18-22 digits); Noon tickets (TKT...); Amazon Vendor Central disputes (DSPT...).
 * The brand is the client named right after the ID (summary lines end "<brand> <platform>"), else the first named in
 * the subject, else in the mail.
 */
export const CASE_MAILBOX = 'info@backboneindia.com';
export const CASE_MAIL_QUERY = (days: number) =>
  `{to:${CASE_MAILBOX} cc:${CASE_MAILBOX} from:${CASE_MAILBOX} deliveredto:${CASE_MAILBOX}} {case ticket claim dispute} newer_than:${days}d`;

export type MailCaseStatus = 'RESOLVED' | 'CLOSED';
export interface MailClient { id: string; name: string }
export interface MailCase { caseId: string; kind: 'case' | 'ticket' | 'dispute'; clientId: string | null; platform: string; text: string; status?: MailCaseStatus }

/** Names the team writes in mails that are not the client's own name. Matched before plain client names. */
export const MAIL_ALIASES: [alias: string, client: string][] = [
  ['jinsdigital', 'jins'], ['brandex', 'jins'], ['nibitcocoblu', 'jins'], ['nibitetrade', 'jins'], ['nibitclicktech', 'jins'], ['nibitinternational', 'jins'],
  ['nibitdistribution', 'nibit'], ['nibitmobile', 'nibit'],
  ['popularfirsttrading', 'boat'], ['popularfirst', 'boat'], // boAt's KSA account
];

/** The portal's own notification mails (they quote case lines back) must never be read as new information. */
export const isPortalMail = (body: string) => /You can choose which notifications come by email|Open in the portal/.test(body);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Plain text of a mail without quoted earlier replies, on one line. */
export function cleanBody(body: string): string {
  const lines: string[] = [];
  for (const l of body.replace(/\r/g, '').split('\n')) {
    if (/^On .{5,120} wrote:\s*$/.test(l.trim())) break;
    if (l.trimStart().startsWith('>')) continue;
    lines.push(l);
  }
  return lines.join('\n').replace(/<https?:[^>]+>/g, ' ').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

/** Lowercase letters and digits of `s`, with where each came from, so a name found in it maps back to a position. */
function normIndex(s: string) {
  let n = ''; const at: number[] = [];
  for (let i = 0; i < s.length; i++) { const c = s[i].toLowerCase(); if (/[a-z0-9]/.test(c)) { n += c; at.push(i); } }
  return { n, at };
}

interface Name { key: string; clientId: string }
function namesOf(clients: MailClient[]): Name[] {
  const out: Name[] = [];
  for (const c of clients) {
    const whole = norm(c.name);
    const parts = [whole, ...c.name.split(/[&,/()·|]|\band\b/i).map(norm)].filter((p) => p.length >= 4);
    for (const p of new Set(parts)) out.push({ key: p, clientId: c.id });
  }
  for (const [alias, client] of MAIL_ALIASES) {
    const hit = clients.find((c) => norm(c.name) === client) ?? clients.find((c) => norm(c.name).startsWith(client));
    if (hit) out.push({ key: alias, clientId: hit.id });
  }
  return out;
}

/** The client named earliest in `s` (longest name wins a tie), and where that name ends in `s`. */
export function firstClient(s: string, names: Name[]): { clientId: string; end: number; start: number } | null {
  const { n, at } = normIndex(s);
  let best: { pos: number; len: number; clientId: string } | null = null;
  for (const nm of names) {
    const pos = n.indexOf(nm.key);
    if (pos < 0) continue;
    if (!best || pos < best.pos || (pos === best.pos && nm.key.length > best.len)) best = { pos, len: nm.key.length, clientId: nm.clientId };
  }
  return best ? { clientId: best.clientId, start: at[best.pos], end: at[best.pos + best.len - 1] + 1 } : null;
}

/** Where the last client named in `s` ends: in a summary that is where the previous line finished. */
function lastClientEnd(s: string, names: Name[]): number {
  const { n, at } = normIndex(s);
  let end = -1;
  for (const nm of names) { const pos = n.lastIndexOf(nm.key); if (pos >= 0) end = Math.max(end, at[pos + nm.key.length - 1] + 1); }
  return end;
}

export function platformOf(win: string, hint: string, body = ''): string {
  const w = win.toLowerCase(), all = `${win} ${hint} ${body}`.toLowerCase();
  const near = `${win} ${hint}`.toLowerCase();
  const uae = /\buae\b|dubai|\baed\b|q-?tech|amazon\.ae/.test(near), ksa = /\bksa\b|saudi/.test(near);
  const ksaHere = /\bksa\b|saudi|popular ?first/.test(w); // the line itself names KSA, or boAt's KSA account
  if (/flipkart/.test(w)) return 'Flipkart';
  if (/\bnoon\b/.test(w)) return ksaHere || (ksa && !uae) ? 'Noon KSA' : 'Noon UAE';
  if (/vendor ?central|vendorcentral|\bvc\b|clicktech|cocoblu|e ?trade|q-?tech|\bdspt/.test(w)) return uae ? 'Amazon UAE' : 'Amazon Vendor India';
  if (/seller ?central|amazon/.test(w)) return uae ? 'Amazon UAE' : ksa ? 'Amazon KSA' : 'Amazon India';
  if (/flipkart/.test(all)) return 'Flipkart';
  if (/\bnoon\b/.test(all)) return ksa && !uae ? 'Noon KSA' : 'Noon UAE';
  if (/vendorcentral|vendor central/.test(all)) return uae ? 'Amazon UAE' : 'Amazon Vendor India';
  if (/amazon|seller central/.test(all)) return uae ? 'Amazon UAE' : 'Amazon India';
  return 'Other';
}

export function statusOf(clause: string): MailCaseStatus | undefined {
  if (/reject|window closed|case (?:is |has been |was )?closed|closed the case/i.test(clause)) return 'CLOSED';
  if (/work in progress|under ?investigation|pending|awaiting|not (?:yet )?(?:been )?(?:resolved|approved|received)|once .{0,40}(?:resolved|approved|released)|will be/i.test(clause)) return undefined;
  if (/resolved|approved|reimburs|(?:payment|amount)[^.]{0,30}(?:released|credited|received)|released[^.]{0,20}payment/i.test(clause)) return 'RESOLVED';
  return undefined;
}

const TOKEN = /\b(IN\d{18,22}|TKT[A-Z0-9]{6,12}|DSPT(?:PSP)?\d{9,13}|\d{11})\b/g;
const KEYWORD = /(case|ticket|claim|dispute|pqv)/i;

/** Every case ID in one mail, merged per ID (a case named twice keeps both lines and the latest status). */
export function casesInMail(mail: { subject: string; body: string }, clients: MailClient[]): MailCase[] {
  const names = namesOf(clients);
  const subject = mail.subject.replace(/\s+/g, ' ').trim();
  const text = `${subject} \n ${cleanBody(mail.body)}`;
  const hits: { id: string; i: number; end: number }[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const id = m[1], i = m.index ?? 0;
    if (/^\d{11}$/.test(id) && (!KEYWORD.test(text.slice(Math.max(0, i - 60), i)) || /[+/]$/.test(text.slice(0, i)))) continue;
    if (/^IN\d/.test(id) && !KEYWORD.test(text.slice(Math.max(0, i - 80), i)) && !/flipkart/i.test(text)) continue;
    hits.push({ id, i, end: i + id.length });
  }
  // A work summary covers several brands, each line closing with its own: there a line with no brand stays unmatched.
  const fallback = /work summary/i.test(subject) ? null : firstClient(subject, names)?.clientId ?? firstClient(text, names)?.clientId ?? null;
  const byId = new Map<string, MailCase>();
  hits.forEach((h, k) => {
    const prevEnd = k > 0 ? hits[k - 1].end : 0;
    // IDs listed together ("X, Y & Z have been approved") share the words that follow the last of them.
    let last = k;
    while (last + 1 < hits.length && /^[\s,&]*(?:and)?[\s,&]*$/i.test(text.slice(hits[last].end, hits[last + 1].i))) last++;
    const nextStart = last + 1 < hits.length ? hits[last + 1].i : text.length;
    const after = text.slice(h.end, h.end + 260), who = firstClient(after, names);
    const platWin = who ? after.slice(0, who.end + 45) : after.slice(0, 160);
    // The line this ID sits on: back to the last full stop (or the previous ID), on to the brand that closes it.
    const back = text.slice(Math.max(prevEnd, h.i - 180), h.i), from = Math.max(back.lastIndexOf('. ') + 1, back.lastIndexOf(' \n ') + 1, lastClientEnd(back, names) + 1, 0);
    const line = `${back.slice(from)}${h.id}${who ? after.slice(0, who.start) : after.slice(0, Math.max(0, after.search(/\.\s/)) || 160)}`.replace(/\s+/g, ' ').trim().replace(/[\s,.;:-]+$/, '');
    const cStart = Math.max(prevEnd, h.i - 120), cut = lastClientEnd(text.slice(cStart, h.i), names);
    const clause = text.slice(cut >= 0 ? cStart + cut : cStart, Math.min(nextStart, hits[last].end + 160)).split(/\bwhile\b|\bwhereas\b|;|\.\s+(?=[A-Z])/).find((s) => s.includes(hits[last].id)) ?? '';
    const kind = h.id.startsWith('TKT') ? 'ticket' : h.id.startsWith('DSPT') ? 'dispute' : 'case';
    const found: MailCase = { caseId: h.id, kind, clientId: who?.clientId ?? fallback, platform: platformOf(platWin, subject, text), text: line.slice(0, 400), status: statusOf(clause) };
    const had = byId.get(h.id);
    if (!had) byId.set(h.id, found);
    else byId.set(h.id, { ...had, clientId: had.clientId ?? found.clientId, text: had.text.includes(found.text) ? had.text : `${had.text} · ${found.text}`.slice(0, 600), status: found.status ?? had.status });
  });
  return [...byId.values()];
}
