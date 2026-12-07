/**
 * Client approval request rules that the browser may use too (no Node modules here): states, limits, file types.
 */
export const REQUEST_DAYS_DEFAULT = 14;
export const MAX_FILES = 6;
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // what one upload request can carry

export type Decision = 'APPROVED' | 'REJECTED' | 'CHANGES';
export type RequestState = 'OPEN' | Decision | 'EXPIRED' | 'REVOKED';

export interface AttachedFile { driveId: string; name: string; mime: string; size: number }

export function requestState(r: { decision: string | null; revokedAt: Date | null; expiresAt: Date }, now = new Date()): RequestState {
  if (r.decision === 'APPROVED' || r.decision === 'REJECTED' || r.decision === 'CHANGES') return r.decision;
  if (r.revokedAt) return 'REVOKED';
  if (r.expiresAt < now) return 'EXPIRED';
  return 'OPEN';
}

export const ACCEPT = '.pdf,.xlsx,.xls,.csv,.docx,.pptx,.jpg,.jpeg,.png,.webp';

/** Can this file be shown in the page itself (rather than only downloaded)? */
export const viewableInline = (mime: string) => mime === 'application/pdf' || mime.startsWith('image/');

export const DECISION_LABEL: Record<Decision, string> = { APPROVED: 'Approved', REJECTED: 'Rejected', CHANGES: 'Changes requested' };
