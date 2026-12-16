/** Marketplace cases raised for a brand: statuses, platforms and who may see or raise them. Tested on its own. */
export const CASE_STATUSES = ['OPEN', 'WAITING_MARKETPLACE', 'WAITING_BRAND', 'RESOLVED', 'CLOSED'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const CASE_STATUS_TEXT: Record<CaseStatus, string> = { OPEN: 'Open', WAITING_MARKETPLACE: 'Waiting on marketplace', WAITING_BRAND: 'Waiting on brand', RESOLVED: 'Resolved', CLOSED: 'Closed' };
export const CASE_PLATFORMS = ['Amazon India', 'Amazon Vendor India', 'Amazon UAE', 'Amazon KSA', 'Amazon US', 'Noon UAE', 'Noon KSA', 'Flipkart', 'Myntra', 'Nykaa', 'Blinkit', 'Zepto', 'Swiggy Instamart', 'Website / Shiprocket', 'CRED / EasyEcom', 'Other'] as const;
export const isClosed = (s: string) => s === 'RESOLVED' || s === 'CLOSED';

export interface CaseUpdate { at: string; byId: string; byName: string; text: string; status?: CaseStatus; client?: boolean }

const OPS = /^(operations|ops)$/i;
/** Operations (Waseem and team), admins and the people who see every brand. */
export const isOpsLike = (u: { role: string; department?: string | null }, seesAll = false) => u.role === 'ADMIN' || seesAll || OPS.test((u.department ?? '').trim());

/** Days a case has been open, from when it was raised to when it was resolved (or today). */
export function ageDays(createdAt: Date | string, resolvedAt: Date | string | null, now = new Date()): number {
  const end = resolvedAt ? new Date(resolvedAt) : now;
  return Math.max(0, Math.floor((end.getTime() - new Date(createdAt).getTime()) / 86_400_000));
}

/** The counts shown on top of a case list. */
export function caseSummary(rows: { status: string; createdAt: Date | string; resolvedAt: Date | string | null }[], now = new Date()) {
  const open = rows.filter((r) => !isClosed(r.status));
  return {
    open: open.length,
    waitingBrand: open.filter((r) => r.status === 'WAITING_BRAND').length,
    over7: open.filter((r) => ageDays(r.createdAt, null, now) > 7).length,
    resolved30: rows.filter((r) => isClosed(r.status) && r.resolvedAt && ageDays(r.resolvedAt, null, now) <= 30).length,
  };
}

/** The updates a brand login may read: only those marked for the client, never internal notes. */
export const clientUpdates = (u: CaseUpdate[]) => u.filter((x) => x.client);

/** What a case's change does to its task: closing the case finishes it, opening the case again brings it back. null = leave it. */
export function caseTaskMove(wasClosed: boolean, nowClosed: boolean, taskStatus: string): 'DONE' | 'IN_PROGRESS' | null {
  const finished = taskStatus === 'DONE' || taskStatus === 'CLOSED';
  if (nowClosed) return finished ? null : 'DONE';
  return wasClosed && finished ? 'IN_PROGRESS' : null;
}

/** Days a case may go without an update before its task turns overdue (Vineeth, 16 Dec 2026). */
export const CASE_FOLLOW_UP_DAYS = 3;
/** When a case's task is due: noon India time, 3 days after the case's latest update. */
export function caseDue(updatedAt: Date): Date {
  const day = new Date(updatedAt.getTime() + 5.5 * 3600e3 + CASE_FOLLOW_UP_DAYS * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${day}T12:00:00+05:30`);
}
