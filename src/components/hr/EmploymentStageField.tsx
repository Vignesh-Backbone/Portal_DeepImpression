'use client';

import { cn } from '@/lib/utils';
import {
  EMPLOYMENT_STAGES, PROBATION_MONTHS, leaveEligibility, resolveStage, type EmploymentStage,
} from '@/lib/leavePolicy';

const IC = 'w-full px-3 py-2 text-sm bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150';
const LABEL = 'text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block';

const noon = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`);
const toYmd = (d: Date) => d.toISOString().slice(0, 10);

/** The joining date plus the probation length, as yyyy-MM-dd. */
export function defaultProbationEnd(joiningDate: string): string {
  const base = joiningDate ? noon(joiningDate) : new Date();
  const d = new Date(base);
  d.setUTCMonth(d.getUTCMonth() + PROBATION_MONTHS);
  return toYmd(d);
}

interface Props {
  stage:           string | null | undefined;
  probationEndsOn: string | null | undefined; // yyyy-MM-dd
  joiningDate:     string | null | undefined; // yyyy-MM-dd
  designation:     string | null | undefined;
  onChange:        (next: { stage: EmploymentStage; probationEndsOn: string | null }) => void;
}

/**
 * One place to say whether someone is an intern, on probation or confirmed. That decides when they start earning
 * the 1.5 days of paid leave a month, and the line underneath says it in plain words.
 */
export function EmploymentStageField({ stage, probationEndsOn, joiningDate, designation, onChange }: Props) {
  const current = resolveStage(stage, designation).stage;
  const joined  = joiningDate ? noon(joiningDate) : new Date();
  const ends    = probationEndsOn || null;
  const preview = leaveEligibility({ stage: current, designation, joiningDate: joined, createdAt: joined, probationEndsOn: ends ? noon(ends) : null });
  const today   = toYmd(new Date());

  function pick(next: EmploymentStage) {
    if (next === 'PROBATION') onChange({ stage: next, probationEndsOn: ends ?? defaultProbationEnd(joiningDate ?? '') });
    else if (next === 'CONFIRMED') onChange({ stage: next, probationEndsOn: ends });
    else onChange({ stage: next, probationEndsOn: null });
  }

  return (
    <div className="space-y-2">
      <label className={LABEL}>Employment Stage</label>
      <div className="flex rounded-lg border border-gray-200 dark:border-violet-900/40 overflow-hidden">
        {EMPLOYMENT_STAGES.map((s) => (
          <button
            key={s.value}
            type="button"
            onClick={() => pick(s.value)}
            className={cn(
              'flex-1 text-center py-2 text-sm font-medium transition-colors duration-150',
              current === s.value ? 'bg-brand text-white' : 'text-gray-600 dark:text-violet-300/55 hover:bg-gray-50 dark:hover:bg-surface-dark-3',
            )}
          >{s.label}</button>
        ))}
      </div>

      {current === 'PROBATION' && (
        <div className="flex items-end gap-3 flex-wrap">
          <div>
            <label className={LABEL}>Probation ends on</label>
            <input
              type="date" value={ends ?? ''} className={cn(IC, 'dark:[color-scheme:dark] w-44')}
              onChange={(e) => onChange({ stage: 'PROBATION', probationEndsOn: e.target.value || null })}
            />
          </div>
          <button
            type="button"
            onClick={() => onChange({ stage: 'CONFIRMED', probationEndsOn: today })}
            className="h-9 px-3 rounded-lg text-sm font-medium border border-gray-200 dark:border-violet-900/40 text-gray-700 dark:text-violet-200/70 hover:bg-gray-50 dark:hover:bg-surface-dark-3"
          >Complete probation today</button>
        </div>
      )}

      <p className="text-xs text-gray-500 dark:text-violet-300/55">
        {preview.summary}
        {!stage && ' (Not set yet: this is worked out from the designation until you save.)'}
      </p>
    </div>
  );
}
