/** Pending tasks for the Dashboard: mine first, then by person or by brand, most urgent first. Pure. */
import { isOpen, isOverdue, NOBODY, NO_BRAND, type GridTask } from './taskGrid';

const RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
const rank = (t: GridTask) => RANK[t.priority ?? ''] ?? 9;
const due = (t: GridTask) => (t.dueDate ? new Date(t.dueDate).getTime() : Infinity);

/** Priority first (P0 → P3), then the earliest due date; tasks with no date go last within a priority. */
export const byUrgency = (a: GridTask, b: GridTask) => rank(a) - rank(b) || due(a) - due(b) || a.humanId.localeCompare(b.humanId);

export const isMine = (t: GridTask, me: string) => t.assignee?.id === me || (t.participants ?? []).some((p) => p.userId === me && p.kind !== 'OFFEREE');

export function myPending<T extends GridTask>(tasks: T[], me: string): T[] {
  return tasks.filter((t) => isOpen(t) && isMine(t, me)).sort(byUrgency);
}

export interface PendingGroup<T> { id: string; name: string; open: number; overdue: number; top: number; tasks: T[] }

/** Everyone's open tasks grouped by person or by brand. Groups with the most urgent work come first. */
export function groupPending<T extends GridTask>(tasks: T[], by: 'person' | 'brand', today: string, skipPerson?: string): PendingGroup<T>[] {
  const groups = new Map<string, PendingGroup<T>>();
  const add = (id: string, name: string, t: T) => {
    const g = groups.get(id) ?? { id, name, open: 0, overdue: 0, top: 9, tasks: [] };
    g.open++; if (isOverdue(t, today)) g.overdue++; g.top = Math.min(g.top, rank(t)); g.tasks.push(t);
    groups.set(id, g);
  };
  for (const t of tasks) {
    if (!isOpen(t)) continue;
    if (by === 'brand') { add(t.client?.id ?? (t.project ? `p:${t.project.id}` : NO_BRAND), t.client?.name ?? t.project?.name ?? 'No brand', t); continue; }
    const owners = new Map<string, string>();
    if (t.assignee) owners.set(t.assignee.id, t.assignee.name);
    for (const p of t.participants ?? []) if (p.kind !== 'OFFEREE') owners.set(p.userId, p.user.name);
    if (!owners.size) owners.set(NOBODY, 'Unassigned');
    for (const [id, name] of owners) if (id !== skipPerson) add(id, name, t);
  }
  for (const g of groups.values()) g.tasks.sort(byUrgency);
  return [...groups.values()].sort((a, b) => a.top - b.top || b.overdue - a.overdue || b.open - a.open || a.name.localeCompare(b.name));
}
