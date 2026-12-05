/** Sales funnel rules. No database here. Dates are "yyyy-MM-dd" strings. */
export type Stage = 'NEW' | 'CONTACTED' | 'MEETING' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST';

export const STAGES: { value: Stage; label: string; chance: number; color: string }[] = [
  { value: 'NEW',         label: 'New lead',    chance: 0.05, color: '#6B7280' },
  { value: 'CONTACTED',   label: 'Contacted',   chance: 0.10, color: '#3B82F6' },
  { value: 'MEETING',     label: 'Meeting',     chance: 0.25, color: '#2B246D' },
  { value: 'PROPOSAL',    label: 'Proposal',    chance: 0.50, color: '#F59E0B' },
  { value: 'NEGOTIATION', label: 'Negotiation', chance: 0.75, color: '#EC4899' },
  { value: 'WON',         label: 'Won',         chance: 1,    color: '#16A34A' },
  { value: 'LOST',        label: 'Lost',        chance: 0,    color: '#DC2626' },
];
export const stageLabel = (s: string) => STAGES.find((x) => x.value === s)?.label ?? s;
export const isOpen = (s: Stage | string) => s !== 'WON' && s !== 'LOST';

export interface LeadLike { stage: Stage | string; valueInr?: number | null }

export interface FunnelSummary {
  byStage:       { stage: Stage; count: number; value: number }[];
  openCount:     number;
  openValue:     number;
  /** open deals' value x the usual chance of each stage: a rough forecast, not a promise */
  weightedValue: number;
  won:           { count: number; value: number };
  lost:          number;
  /** won / (won + lost), as 0-100, or null before any deal is closed */
  winRate:       number | null;
}

const round = (n: number) => Math.round(n);

export function summarize(leads: LeadLike[]): FunnelSummary {
  const byStage = STAGES.map((s) => {
    const inStage = leads.filter((l) => l.stage === s.value);
    return { stage: s.value, count: inStage.length, value: round(inStage.reduce((n, l) => n + (l.valueInr ?? 0), 0)) };
  });
  const open = byStage.filter((b) => isOpen(b.stage));
  const weighted = open.reduce((n, b) => n + b.value * (STAGES.find((s) => s.value === b.stage)?.chance ?? 0), 0);
  const won = byStage.find((b) => b.stage === 'WON')!;
  const lost = byStage.find((b) => b.stage === 'LOST')!;
  return {
    byStage,
    openCount: open.reduce((n, b) => n + b.count, 0),
    openValue: open.reduce((n, b) => n + b.value, 0),
    weightedValue: round(weighted),
    won: { count: won.count, value: won.value },
    lost: lost.count,
    winRate: won.count + lost.count === 0 ? null : round((won.count / (won.count + lost.count)) * 100),
  };
}

export type FollowUp = 'overdue' | 'today' | 'soon' | null;

/** Is the next follow-up late, today, or within the next 3 days? Closed deals have none. */
export function followUpStatus(stage: Stage | string, nextFollowUp: string | null | undefined, today: string): FollowUp {
  if (!isOpen(stage) || !nextFollowUp) return null;
  if (nextFollowUp < today) return 'overdue';
  if (nextFollowUp === today) return 'today';
  const days = Math.round((new Date(`${nextFollowUp}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400e3);
  return days <= 3 ? 'soon' : null;
}

/** Should the reminder for this lead go out today? Once per follow-up date. */
export function leadNeedsReminder(l: { stage: string; nextFollowUp?: string | null; followUpRemindedFor?: string | null }, today: string): boolean {
  if (!isOpen(l.stage) || !l.nextFollowUp) return false;
  if (l.followUpRemindedFor === l.nextFollowUp) return false;
  return l.nextFollowUp <= today;
}
