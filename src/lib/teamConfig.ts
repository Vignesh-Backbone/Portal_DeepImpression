import type { Team } from '@prisma/client';

export interface TeamConfig {
  label:   string;
  chipCls: string; // bg + text, light & dark
}

export const TEAM_CONFIG: Record<Team, TeamConfig> = {
  MARKETING: { label: 'Marketing', chipCls: 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
  DESIGN:    { label: 'Design',    chipCls: 'bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300' },
  DEV:       { label: 'Dev',       chipCls: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300' },
  KEY_ACCOUNTS: { label: 'Key Accounts', chipCls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
  OPS:       { label: 'Ops',       chipCls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
  WAREHOUSE: { label: 'Warehouse', chipCls: 'bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300' },
  ADS:       { label: 'Ads',       chipCls: 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300' },
};

export const PHASE_LABEL: Record<string, string> = {
  RESEARCH: 'Research',
  FORECAST: 'Forecast',
  BUILD:    'Build',
  LAUNCH:   'Launch',
  OPTIMIZE: 'Optimize',
};
