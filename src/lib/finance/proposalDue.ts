/**
 * Deals that are waiting for their proposal: the meeting has happened (or the minutes say a proposal is the next step)
 * and nothing has been sent yet. These go on the owner's task list and into "Needs your decision". No database here.
 */
export interface ActLike { kind: string; ref?: string | null; text: string; createdAt: Date | string }

const dayOf = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
/** The day a meeting hint is about: Desk writes it as `… on 2026-12-16 …` (invite) or `… of 2026-12-16` (minutes). */
const dayIn = (text: string) => [...text.matchAll(/\b(?:on|of) (\d{4}-\d{2}-\d{2})\b/g)].pop()?.[1] ?? null;

/** Activities Desk writes about the proposal task itself: they are not a step in the deal. */
export const isTaskNote = (a: { ref?: string | null }) => !!a.ref?.startsWith('ptask:');
/** The task id kept on a deal's proposal-task note. */
export const taskIdOf = (ref: string) => ref.slice('ptask:'.length);

/**
 * The day (yyyy-MM-dd) since which this deal has been waiting for its proposal, or null.
 * Meeting stage: the latest meeting that has already taken place. Earlier stages: only when minutes say that a
 * proposal is the next step. From Proposal onwards, and for closed deals, nothing is due.
 */
export function proposalDueSince(l: { stage: string; stageChangedAt: Date | string }, acts: ActLike[], today: string): string | null {
  if (l.stage === 'MEETING') {
    const days = acts.filter((a) => a.kind === 'MEETING').map((a) => dayIn(a.text) ?? dayOf(a.createdAt));
    if (!days.length) days.push(dayOf(l.stageChangedAt));
    return days.filter((d) => d <= today).sort().pop() ?? null;
  }
  if (l.stage === 'NEW' || l.stage === 'CONTACTED') {
    const said = acts.filter((a) => /proposal is the next step/i.test(a.text)).map((a) => dayIn(a.text) ?? dayOf(a.createdAt));
    return said.filter((d) => d <= today).sort().pop() ?? null;
  }
  return null;
}
