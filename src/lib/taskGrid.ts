/**
 * The "Team" view of the Task Board: people across the top, brands down the side, each open task in the
 * cell of the person who owns it and the brand it is for. Pure, so it can be tested.
 */
export interface GridTask {
  id: string; humanId: string; title: string; status: string; priority?: string | null;
  dueDate?: Date | string | null;
  assignee?: { id: string; name: string; avatarUrl?: string | null } | null;
  participants?: { userId: string; kind?: string; user: { id: string; name: string; avatarUrl?: string | null } }[];
  client?: { id: string; name: string } | null;
  project?: { id: string; name: string } | null;
}
export interface GridPerson { id: string; name: string; avatarUrl: string | null; open: number; overdue: number }
export interface GridBrand { id: string; name: string; open: number; overdue: number }
export interface TaskGrid<T extends GridTask> { people: GridPerson[]; brands: GridBrand[]; cell: (brandId: string, personId: string) => T[]; total: number; overdue: number }

export const NOBODY = '__nobody__';
export const NO_BRAND = '__no_brand__';
const CLOSED = new Set(['DONE', 'CLOSED']);
const RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

export const isOpen = (t: Pick<GridTask, 'status'>) => !CLOSED.has(t.status);
/** Overdue = still open and due before the start of today (India time). */
export function isOverdue(t: Pick<GridTask, 'status' | 'dueDate'>, todayKey: string): boolean {
  if (!t.dueDate || !isOpen(t)) return false;
  return dayKey(t.dueDate) < todayKey;
}
export const dayKey = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

const byDue = (a: GridTask, b: GridTask) => {
  const x = a.dueDate ? new Date(a.dueDate).getTime() : Infinity, y = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
  return x - y || (RANK[a.priority ?? ''] ?? 9) - (RANK[b.priority ?? ''] ?? 9) || a.humanId.localeCompare(b.humanId);
};

export function buildTaskGrid<T extends GridTask>(tasks: T[], todayKey: string): TaskGrid<T> {
  const people = new Map<string, GridPerson>();
  const brands = new Map<string, GridBrand>();
  const cells = new Map<string, T[]>();
  let total = 0, overdue = 0;

  for (const t of tasks) {
    if (!isOpen(t)) continue;
    total++;
    const late = isOverdue(t, todayKey);
    if (late) overdue++;

    const brandId = t.client?.id ?? (t.project ? `p:${t.project.id}` : NO_BRAND);
    const brandName = t.client?.name ?? t.project?.name ?? 'No brand';
    const b = brands.get(brandId) ?? { id: brandId, name: brandName, open: 0, overdue: 0 };
    b.open++; if (late) b.overdue++;
    brands.set(brandId, b);

    // The owner, plus everyone sharing the task ("together"); an offer nobody took yet stays with the owner only.
    const owners = new Map<string, { id: string; name: string; avatarUrl?: string | null }>();
    if (t.assignee) owners.set(t.assignee.id, t.assignee);
    for (const p of t.participants ?? []) if (p.kind !== 'OFFEREE') owners.set(p.userId, p.user);
    if (!owners.size) owners.set(NOBODY, { id: NOBODY, name: 'Unassigned' });

    for (const o of owners.values()) {
      const p = people.get(o.id) ?? { id: o.id, name: o.name, avatarUrl: o.avatarUrl ?? null, open: 0, overdue: 0 };
      p.open++; if (late) p.overdue++;
      people.set(o.id, p);
      const k = `${brandId}|${o.id}`;
      cells.set(k, [...(cells.get(k) ?? []), t]);
    }
  }
  for (const list of cells.values()) list.sort(byDue);

  const last = (id: string, special: string) => (id === special ? 1 : 0);
  return {
    people: [...people.values()].sort((a, b) => last(a.id, NOBODY) - last(b.id, NOBODY) || a.name.localeCompare(b.name)),
    brands: [...brands.values()].sort((a, b) => last(a.id, NO_BRAND) - last(b.id, NO_BRAND) || a.name.localeCompare(b.name)),
    cell: (brandId, personId) => cells.get(`${brandId}|${personId}`) ?? [],
    total, overdue,
  };
}
