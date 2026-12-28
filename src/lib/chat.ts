/**
 * Team chat: one-to-one and group chats between Desk members. Pure helpers shared by the API and the page.
 * New messages show up by polling (every few seconds while the chat is open), not a live connection: Desk runs on
 * Vercel, which cannot hold one open.
 */

export const CHAT_MAX_TEXT = 4000;
export const CHAT_MAX_GROUP = 50;
/** How often the open chat asks for new messages, and how often the header badge refreshes (ms). */
export const CHAT_POLL_OPEN = 4000;
export const CHAT_POLL_BADGE = 15000;     // also how quickly a new-message pop-up appears
/** A tab in the background checks this often, only to raise a desktop alert. */
export const CHAT_POLL_HIDDEN = 60000;

/**
 * How long until the header badge checks again (ms), or false to stop. Every open tab runs this all day, so it is the
 * most-called address in Desk: a tab nobody is looking at checks slowly, and not at all when this browser gets its
 * alerts pushed by the server. The check runs again the moment the tab is looked at.
 */
export function chatBadgePoll(visible: boolean, pushed: boolean): number | false {
  if (visible) return CHAT_POLL_BADGE;
  return pushed ? false : CHAT_POLL_HIDDEN;
}

/** The one DIRECT room two people share: same key whoever starts it. */
export const directKey = (a: string, b: string) => [a, b].sort().join(':');

/** Task IDs written in a message (TASK-095, BUG-012, or a project prefix like GW-001), each once, in order. */
export function taskIdsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out.slice(0, 10);
}

export type ChatPart = { kind: 'text'; text: string } | { kind: 'task'; humanId: string; id: string };

/** Splits a message into plain text and the task IDs that were found as tasks, so those render as links. */
export function chatParts(text: string, refs: { id: string; humanId: string }[] | null | undefined): ChatPart[] {
  const known = new Map((refs ?? []).map((r) => [r.humanId, r.id]));
  if (!known.size) return [{ kind: 'text', text }];
  const parts: ChatPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/g)) {
    const id = known.get(m[1]);
    if (!id) continue;
    if (m.index! > last) parts.push({ kind: 'text', text: text.slice(last, m.index) });
    parts.push({ kind: 'task', humanId: m[1], id });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/** What a room is called for the person looking at it: the group's name, or the other person's name. */
export function roomTitle(room: { kind: string; name?: string | null; memberIds: string[] }, me: string, names: Map<string, string>): string {
  if (room.kind === 'GROUP') return room.name?.trim() || room.memberIds.filter((id) => id !== me).map((id) => names.get(id) ?? 'Someone').slice(0, 3).join(', ');
  const other = room.memberIds.find((id) => id !== me);
  return (other && names.get(other)) || 'Just you';
}

/** Members for a new chat: the creator plus the chosen people, each once. */
export function chatMembers(me: string, chosen: string[]): string[] {
  return [...new Set([me, ...chosen.filter(Boolean)])];
}

/** The one-line preview kept on the room. */
export const preview = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text).replace(/\s+/g, ' ');

/** A title for a task made from a message: its first line, trimmed to fit. */
export function taskTitleFrom(text: string): string {
  const line = text.trim().split('\n')[0].trim();
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}

/** Days of task work on a brand that make someone part of its team for a brand group. */
export const BRAND_TEAM_DAYS = 120;

export interface ChatAlert { roomId: string; title: string; author: string; text: string; at: string; unread: number; kind: 'DIRECT' | 'GROUP' }

/**
 * Which chats should pop up: a chat whose newest message is newer than the last one this browser already alerted
 * for. `seen` is that per-chat time (kept in the browser). The open chat (if the page is visible) never pops up.
 */
export function chatAlertsToShow(latest: ChatAlert[], seen: Record<string, string>, openRoomId: string | null): ChatAlert[] {
  return latest.filter((a) => a.roomId !== openRoomId && (!seen[a.roomId] || Date.parse(a.at) > Date.parse(seen[a.roomId])))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
