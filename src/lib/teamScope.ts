/**
 * What Desk's task readers (mail, WhatsApp/chat, Fathom) leave alone or must not give to the wrong person.
 * - Mails from or to an out-of-scope address are not Desk's business (Vineeth, 17 Dec 2026): no task, no move.
 * - A team member whose namesake works outside Backbone: work outside their scope that names them is the
 *   namesake's, never theirs. Vignesh at Backbone does warehouse, shipping and dispatch, and accounting that Anju
 *   gives him; website, social media, design and ads work for "Vignesh" is Vignesh of Deep Impression (outside).
 */
export const OUT_OF_SCOPE_MAIL = ['marketing02@salpido.in'];

const addrs = (s: string) => (s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());

export const mailOutOfScope = (m: { fromEmail?: string | null; to?: string | null; cc?: string | null }) =>
  [String(m.fromEmail ?? '').toLowerCase(), ...addrs(m.to ?? ''), ...addrs(m.cc ?? '')].some((a) => OUT_OF_SCOPE_MAIL.includes(a));

interface Scoped { first: string; does: RegExp; note: string }
export const SCOPED: Scoped[] = [{
  first: 'vignesh',
  does: /warehouse|shipping|ship(ment)?s?\b|dispatch|consignment|stock|inventory|\bgrn\b|inward|courier|appointment|\bpo\b|purchase order|pick(ing)?\b|pack(ing)?\b|label|e-?way|invoice|account|payment|ledger|tally|\bgst\b|reconcil|bill/i,
  note: 'handles only warehouse, shipping and dispatch work, and accounting work Anju gives him. Website, social media, design, content, ads or Meta work asked of a "Vignesh" is for Vignesh of Deep Impression, an outside agency: never make it his task (leave it out).',
}];

const firstOf = (s?: string | null) => String(s ?? '').toLowerCase().trim().split(/\s+/)[0] ?? '';

/** "DI X BB", "Rayler x DI x BB": a meeting with Deep Impression, so the Vignesh in it is theirs, whatever the work. */
const withDeepImpression = (title?: string) => /(^|[^a-z])di([^a-z]|$)|deep\s*impression/i.test(title ?? '');

/** True when this person, named for this work, is the wrong one: their namesake outside Backbone does it. */
export function wrongNamesake(name: string | null | undefined, work: string, meetingTitle?: string): boolean {
  const s = SCOPED.find((x) => x.first === firstOf(name));
  return !!s && (withDeepImpression(meetingTitle) || !s.does.test(work));
}

/** Lines for the readers' prompts, under the team list. */
export function ownerNotes(team: { name?: string | null; email: string }[]): string {
  const lines = team.flatMap((p) => { const s = SCOPED.find((x) => x.first === firstOf(p.name)); return s ? [`- ${p.name} <${p.email}> ${s.note}`] : []; });
  return lines.length ? `\n\nWho does what:\n${lines.join('\n')}` : '';
}

/** One owner correction, as the readers see it. */
export const correctionLine = (title: string, brand: string | null, from: string, to: string) =>
  `- "${title.slice(0, 120)}"${brand ? ` (${brand})` : ''}: Desk gave it to ${from}; the team moved it to ${to}.`;

/** The team's owner corrections under the team list: the readers pick owners the way the team did. */
export function correctionNotes(lines?: string[]): string {
  return lines?.length ? `\n\nOwner corrections the team made on tasks Desk created (newest first). When new work is like one of these, give it to the person the team chose, not the one Desk first picked:\n${lines.join('\n')}` : '';
}
