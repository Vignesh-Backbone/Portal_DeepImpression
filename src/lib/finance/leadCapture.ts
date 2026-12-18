/**
 * Proposals sent by mail (or forwarded from WhatsApp) and agreements created in the portal move leads along the funnel.
 * This file only decides which lead something belongs to and what stage follows. No database here.
 */
import type { Stage } from './funnel';

/** Letters and digits only, without company endings: "Boat Lifestyle Pvt. Ltd." → "boatlifestyle". */
export function brandKey(v: string | null | undefined): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/\b(private|pvt|limited|ltd|llp|inc|llc|fze|fzco|fz|co|company|india|international|intl|the)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'proton.me', 'protonmail.com', 'zoho.com']);

/** The company part of an email address, unless it is a free mail service: "ravi@boat-lifestyle.com" → "boatlifestyle". */
export function domainKey(email: string | null | undefined): string {
  const d = String(email ?? '').toLowerCase().split('@')[1]?.trim();
  if (!d || FREE_MAIL.has(d) || d.endsWith('backboneindia.com')) return '';
  return brandKey(d.split('.')[0]);
}

export interface LeadLike { id: string; name: string; company: string | null; email: string | null; stage: string; updatedAt: Date | string }

/**
 * The lead a brand / email belongs to. Same brand name, or one name containing the other (at least 4 letters),
 * or the same company email domain. Open leads win over closed ones, then the most recently touched.
 */
export function findLead<T extends LeadLike>(leads: T[], q: { brand?: string | null; email?: string | null }): T | null {
  const b = brandKey(q.brand);
  const dk = domainKey(q.email);
  const em = String(q.email ?? '').toLowerCase().trim();
  const score = (l: T) => {
    const lk = brandKey(l.company) || brandKey(l.name);
    if (em && l.email && l.email.toLowerCase().trim() === em) return 4;
    if (b && lk && lk === b) return 3;
    if (dk && (domainKey(l.email) === dk || lk === dk)) return 2;
    if (b && lk && Math.min(b.length, lk.length) >= 4 && (lk.includes(b) || b.includes(lk))) return 1;
    return 0;
  };
  const open = (s: string) => (s === 'WON' || s === 'LOST' ? 0 : 1);
  const hits = leads.map((l) => ({ l, s: score(l) })).filter((h) => h.s > 0);
  hits.sort((a, c) => c.s - a.s || open(c.l.stage) - open(a.l.stage) || +new Date(c.l.updatedAt) - +new Date(a.l.updatedAt));
  return hits[0]?.l ?? null;
}

const ORDER: Stage[] = ['NEW', 'CONTACTED', 'MEETING', 'PROPOSAL', 'NEGOTIATION', 'WON'];

/** A proposal moves a lead up to Proposal (never back from Negotiation); a lost or won deal reopens as a new proposal. */
export function stageAfterProposal(current: string): Stage {
  if (current === 'WON' || current === 'LOST') return 'PROPOSAL';
  return ORDER.indexOf(current as Stage) >= ORDER.indexOf('PROPOSAL') ? (current as Stage) : 'PROPOSAL';
}

/** Brand name from a sent proposal: "Proposal – Boat | Backbone" / "Backbone x Boat: Amazon proposal" → "Boat". */
export function brandFromSubject(subject: string | null | undefined): string | null {
  let s = String(subject ?? '').replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  const y = s.match(/^([^|:–]+?)\s+(?:x|×|&)\s+backbone\b/i); // "Sennheiser Professional x Backbone: … proposal"
  if (y) return y[1].replace(/\bproposal\b.*$/i, '').trim() || null;
  const x = s.match(/backbone\s*(?:consultancy)?\s*(?:x|×|&|and|for|-|–|\|)\s*([^|:–\-]+)/i);
  if (x) return x[1].replace(/proposal.*$/i, '').trim() || null;
  s = s.replace(/\b(commercial|business|service|services|amazon|e-?commerce|marketplace|revised|updated|final|whatsapp)?\s*proposals?\b/gi, ' ')
    .replace(/\b(backbone( consultancy)?|whatsapp|for|from|to|of|regarding|re)\b/gi, ' ')
    .replace(/[|:–\-_()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s || null;
}

const emailsIn = (s: string) => (String(s || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((a) => a.toLowerCase());

/**
 * A proposal in a mail copied to info@: sent by the team, with "proposal" in the subject or an attachment name.
 * Sent to someone outside = an email proposal to them; sent only to info@ by its sender = a WhatsApp proposal forwarded
 * there. Mails between colleagues are not proposals. Null when it is not one.
 */
export function proposalInMail(m: { fromEmail: string; to: string; cc: string; subject: string; files?: string[] }, team = 'backboneindia.com', info = 'info@backboneindia.com') {
  const from = m.fromEmail.toLowerCase();
  if (!from.endsWith(`@${team}`)) return null;
  if (!/proposal/i.test(m.subject) && !(m.files ?? []).some((f) => /proposal/i.test(f))) return null;
  if (/^\s*(re|fw|fwd)\s*:/i.test(m.subject) && !(m.files ?? []).some((f) => /proposal/i.test(f))) return null; // a reply in the thread, not the proposal itself
  const to = emailsIn(m.to), cc = emailsIn(m.cc);
  const external = [...to, ...cc].filter((a) => !a.endsWith(`@${team}`));
  if (external.length) {
    const toEmail = external[0];
    const named = `${m.to},${m.cc}`.split(',').find((p) => p.toLowerCase().includes(toEmail));
    const toName = named?.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim() ?? null;
    return { channel: 'EMAIL' as const, toEmail, toName };
  }
  const others = [...to, ...cc].filter((a) => a !== info && a !== from);
  if (!to.includes(info) || others.length) return null;
  return { channel: 'WHATSAPP' as const, toEmail: null, toName: null };
}
