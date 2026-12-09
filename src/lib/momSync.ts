// MOM tracker <-> Desk tasks, both ways.
// An action point from meeting minutes becomes a Desk task carrying its tracker ID (momId). After that the two
// are kept in step: finishing the task in the Desk closes the row in the tracker, and closing the row in the
// tracker finishes the task in the Desk. Pure rules here; the route does the reading and writing.

export interface MomRow { id: string; status: string }
export interface MomTask { id: string; humanId: string; momId: string; status: string; doneAt: Date | string | null }

const SHEET_CLOSED = /^(closed|done|completed|complete)\b/i;
export const sheetClosed = (status: string) => SHEET_CLOSED.test(String(status ?? '').trim());
export const deskDone = (status: string) => status === 'DONE' || status === 'CLOSED' || status === 'VERIFIED';

const day = (d: Date | string | null) => {
  const t = d ? new Date(d) : new Date();
  return new Date(t.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);   // India date
};

export interface MomPlan {
  /** Tracker rows to mark Closed (the task was finished in the Desk). */
  toSheet: { id: string; status: 'Closed'; evidence: string }[];
  /** Desk task ids to mark Done (the row was closed in the tracker). */
  toDesk: { taskId: string; humanId: string; momId: string }[];
}

export function planMomSync(rows: MomRow[], tasks: MomTask[]): MomPlan {
  const byId = new Map(rows.map((r) => [String(r.id).trim(), r]));
  const plan: MomPlan = { toSheet: [], toDesk: [] };
  for (const t of tasks) {
    const row = byId.get(t.momId.trim());
    if (!row) continue;                                   // row removed from the tracker: leave the task alone
    const closed = sheetClosed(row.status), done = deskDone(t.status);
    if (done && !closed) plan.toSheet.push({ id: row.id, status: 'Closed', evidence: `Done in Backbone Desk (${t.humanId}) on ${day(t.doneAt)}` });
    else if (!done && closed) plan.toDesk.push({ taskId: t.id, humanId: t.humanId, momId: t.momId });
  }
  return plan;
}
