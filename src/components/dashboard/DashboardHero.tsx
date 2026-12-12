'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { Moon, Sun, Sunrise, Sunset } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/shared/UserAvatar';
import type { PresenceEntry } from '@/hooks/useDashboard';

export interface HeroStat { label: string; value: ReactNode; accent?: boolean; href?: string; onClick?: () => void }

/** The banner's sky follows the time of day: dawn, bright day, sunset, night. */
const SKY = {
  morning:   { label: 'Good morning',   icon: Sunrise, bg: 'from-amber-50 via-rose-50/60 to-white dark:from-[#2a1a12] dark:via-surface-dark-3 dark:to-surface-dark-3', glow: 'bg-amber-400/30 dark:bg-amber-500/20', glow2: 'bg-rose-400/20 dark:bg-rose-400/10', chip: 'text-amber-600 dark:text-amber-400' },
  afternoon: { label: 'Good afternoon', icon: Sun,     bg: 'from-sky-50 via-white to-white dark:from-[#0f1d33] dark:via-surface-dark-3 dark:to-surface-dark-3',       glow: 'bg-sky-400/30 dark:bg-sky-500/20',     glow2: 'bg-brand/15 dark:bg-brand/15',        chip: 'text-sky-600 dark:text-sky-400' },
  evening:   { label: 'Good evening',   icon: Sunset,  bg: 'from-orange-50 via-violet-50 to-white dark:from-[#2a1426] dark:via-surface-dark-3 dark:to-surface-dark-3', glow: 'bg-orange-400/30 dark:bg-orange-500/20', glow2: 'bg-brand/25 dark:bg-brand/20',        chip: 'text-orange-600 dark:text-orange-400' },
  night:     { label: 'Still up',       icon: Moon,    bg: 'from-indigo-50 via-violet-50/50 to-white dark:from-[#121433] dark:via-surface-dark-3 dark:to-surface-dark-3', glow: 'bg-indigo-400/30 dark:bg-indigo-500/25', glow2: 'bg-violet-400/20 dark:bg-violet-500/15', chip: 'text-indigo-600 dark:text-indigo-300' },
} as const;
const partOfDay = (h: number): keyof typeof SKY => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night');

/** The welcome banner: a greeting, one data-driven sentence, three key numbers, and who's in right now. */
export function DashboardHero({ firstName, summary, stats, present, children }: {
  firstName: string;
  summary:   ReactNode;
  stats:     HeroStat[];
  present:   PresenceEntry[];
  children?: ReactNode;
}) {
  const sky = SKY[partOfDay(new Date().getHours())];
  const greeting = sky.label;
  const SkyIcon = sky.icon;
  const online = present.filter((p) => p.status === 'present' || p.status === 'wfh' || p.status === 'half_day');

  return (
    <section className={cn('relative overflow-hidden rounded-2xl border border-black/10 bg-gradient-to-br dark:border-white/10', sky.bg)}>
      {/* soft glow + fine grid, like the Nexora hero */}
      <div aria-hidden className={cn('pointer-events-none absolute -right-24 -top-24 size-80 rounded-full blur-3xl', sky.glow)} />
      <div aria-hidden className={cn('pointer-events-none absolute -bottom-32 left-1/4 size-72 rounded-full blur-3xl', sky.glow2)} />
      {/* rings radiating from the top-right corner, from the Nexora analytics banner */}
      <div aria-hidden className="pointer-events-none absolute inset-0 text-zinc-900 opacity-[0.08] [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_28px,currentColor_28px_29px)] [mask-image:linear-gradient(to_bottom_left,black,transparent_75%)] dark:text-white" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-50 [background-image:radial-gradient(rgba(0,0,0,0.06)_1px,transparent_1px)] [background-size:18px_18px] dark:[background-image:radial-gradient(rgba(255,255,255,0.05)_1px,transparent_1px)]" />

      <div className="relative flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
            </span>
            <span className={cn('inline-flex items-center gap-1 text-xs font-medium', sky.chip)}><SkyIcon className="size-3.5" /></span>
            <span className="text-xs text-zinc-500">{format(new Date(), 'EEEE, d MMMM yyyy')}</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 dark:text-white">{greeting}, {firstName}</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-zinc-600 dark:text-zinc-300">{summary}</p>
          {children && <div className="mt-4">{children}</div>}
        </div>

        <div className="flex shrink-0 flex-col gap-4 sm:flex-row sm:items-center lg:flex-col lg:items-end">
          <dl className="flex items-stretch divide-x divide-black/10 dark:divide-white/10">
            {stats.map((s) => {
              const body = (
                <>
                  <dt className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 group-hover:text-brand">{s.label}</dt>
                  <dd className={cn('mt-1 text-2xl font-semibold tabular-nums', s.accent ? 'text-brand' : 'text-zinc-950 dark:text-white')}>{s.value}</dd>
                </>
              );
              if (s.onClick) return <button key={s.label} type="button" onClick={s.onClick} className="group block px-5 text-left first:pl-0 last:pr-0 hover:opacity-90">{body}</button>;
              return s.href
                ? <Link key={s.label} href={s.href} className="group block px-5 first:pl-0 last:pr-0 hover:opacity-90">{body}</Link>
                : <div key={s.label} className="px-5 first:pl-0 last:pr-0">{body}</div>;
            })}
          </dl>
          {online.length > 0 && (
            <div className="flex items-center gap-2.5">
              <div className="flex -space-x-2">
                {online.slice(0, 5).map((p) => (
                  <div key={p.id} className="rounded-full ring-2 ring-white dark:ring-surface-dark-3" title={p.name}>
                    <UserAvatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
                  </div>
                ))}
                {online.length > 5 && (
                  <span className="flex size-7 items-center justify-center rounded-full bg-zinc-200 text-[10px] font-semibold text-zinc-600 ring-2 ring-white dark:bg-zinc-700 dark:text-zinc-200 dark:ring-surface-dark-3">+{online.length - 5}</span>
                )}
              </div>
              <span className="text-xs text-zinc-500">{online.length} in today</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
