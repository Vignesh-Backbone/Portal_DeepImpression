/** Small helpers the pages and the server share. Nothing here reads a spreadsheet, so the browser can load it. */
import type { DueRow } from './dues';

/** Components whose payable is typed in from the filed return, because no uploaded file carries it. */
export const TYPED_COMPONENTS = ['GST', 'TDS_OTHER'];
export const dueKey = (component: string, month: string) => `due:${component}:${month}`;

/** The plain question a mismatch asks, ready to send to whoever keeps the accounts. */
export function dueQuestion(name: string, monthLabel: string, r: Pick<DueRow, 'due' | 'paid' | 'status'>, inr: (n: number) => string): string {
  if (r.status === 'NOT_SEEN') return `${name} for ${monthLabel}: ${inr(r.due ?? 0)} is payable, but no payment is seen in the bank statement. Was it paid? If yes, on which date and from which account?`;
  if (r.status === 'SHORT') return `${name} for ${monthLabel}: ${inr(r.due ?? 0)} is payable, but only ${inr(r.paid)} is seen paid from the bank. What is the difference of ${inr((r.due ?? 0) - r.paid)}?`;
  if (r.status === 'OVER') return `${name} for ${monthLabel}: ${inr(r.due ?? 0)} is payable, but ${inr(r.paid)} was paid from the bank. What is the extra ${inr(r.paid - (r.due ?? 0))} for (interest, late fee, an earlier month)?`;
  if (r.status === 'PAID_ONLY') return `${name}: ${inr(r.paid)} was paid for ${monthLabel}. What was the payable for that month as per the return?`;
  return `${name} for ${monthLabel}: `;
}

/** A bank line's lasting name: the same line keeps it when a newer statement replaces the older one. */
export const bankKey = (l: { account: string; date: string; withdrawal: number; deposit: number; ref?: string | null; narration: string }) =>
  `bank:${l.account}:${l.date}:${l.withdrawal}:${l.deposit}:${(l.ref ?? '').trim() || l.narration.replace(/\s+/g, ' ').trim().slice(0, 60)}`;

/** What a reply does to a question: the person asked answering it marks it answered; anyone else writing sends it back. */
export function afterReply(q: { toId: string; status: string }, byId: string): 'OPEN' | 'ANSWERED' {
  return byId === q.toId ? 'ANSWERED' : 'OPEN';
}
