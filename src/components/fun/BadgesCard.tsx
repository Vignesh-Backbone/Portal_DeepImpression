'use client';

import { useState } from 'react';
import { Award, Hammer } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BADGES, shortNumber, TIER_NAMES } from '@/lib/fun/badges';
import { useBadges } from '@/hooks/useBadges';
import { TaskLink } from '@/components/tasks/TaskLink';

export const TIER_RING = ['ring-zinc-200 dark:ring-white/10', 'ring-[#B8733A]', 'ring-[#A1A8B3]', 'ring-[#E0A800]'];
export const TIER_CHIP = [
  'border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400',
  'border-[#B8733A]/40 bg-[#B8733A]/10 text-[#8a5427] dark:text-[#e0a170]',
  'border-[#A1A8B3]/50 bg-[#A1A8B3]/15 text-[#5b6270] dark:text-[#cfd4dc]',
  'border-[#E0A800]/50 bg-[#E0A800]/15 text-[#8a6700] dark:text-[#ffd34d]',
];
const BAR = ['bg-zinc-300', 'bg-[#B8733A]', 'bg-[#A1A8B3]', 'bg-[#E0A800]'];

/** Badges earned from real work, bronze → silver → gold, with progress to the next tier. */
export function BadgesCard({ userId, firstName }: { userId?: string | null; firstName?: string }) {
  const { data, isLoading } = useBadges(userId);
  const [open, setOpen] = useState<string | null>(null);
  const earned = data?.badges.filter((b) => b.tier > 0).length ?? 0;

  return (
    <section className="@container relative overflow-hidden rounded-2xl border border-black/10 bg-white dark:border-white/10 dark:bg-surface-dark-3">
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-amber-300/20 blur-3xl dark:bg-amber-400/10" />
      <div className="relative p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-zinc-950 dark:text-white">{firstName ? `${firstName}'s badges` : 'Your badges'}</p>
            <p className="mt-0.5 text-xs text-zinc-500">{isLoading ? 'Counting…' : `${earned} of ${BADGES.length} earned · from real work, never from hours or attendance`}</p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-black/10 p-0.5 shadow-sm dark:border-white/10">
            <span className="flex size-full items-center justify-center rounded-md bg-gradient-to-br from-amber-400 to-orange-600 text-white"><Award className="size-4" /></span>
          </span>
        </div>

        {data?.workingOn && (
          <TaskLink taskId={data.workingOn.id} className="mt-4 flex items-center gap-2 rounded-xl border border-brand/20 bg-brand/5 px-3 py-2 text-sm transition-colors hover:bg-brand/10">
            <Hammer className="size-4 shrink-0 text-brand" />
            <span className="shrink-0 text-xs font-medium text-zinc-500">Working on</span>
            <span className="truncate font-medium text-zinc-900 dark:text-white">{data.workingOn.title}</span>
            <span className="ml-auto shrink-0 font-mono text-[11px] text-zinc-400">{data.workingOn.humanId}</span>
          </TaskLink>
        )}

        <div className="mt-4 grid gap-2 @xl:grid-cols-2">
          {(isLoading ? BADGES.map((b) => ({ id: b.id, value: 0, tier: 0 as const, next: b.tiers[0], pct: 0 })) : data?.badges ?? []).map((p) => {
            const b = BADGES.find((x) => x.id === p.id)!;
            const isOpen = open === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setOpen(isOpen ? null : b.id)}
                aria-expanded={isOpen}
                className={cn('flex flex-col gap-2 rounded-xl border border-black/5 bg-zinc-50/70 p-3 text-left transition-all hover:border-black/10 hover:bg-white hover:shadow-sm dark:border-white/5 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]', isLoading && 'animate-pulse')}
              >
                <div className="flex items-center gap-3">
                  <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-xl ring-[3px] dark:bg-surface-dark-2', TIER_RING[p.tier], p.tier === 0 && 'grayscale opacity-60')}>{b.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{b.name}</p>
                    <p className="truncate text-xs text-zinc-500">
                      {p.next === null ? `${shortNumber(p.value, b.unit)} · top tier reached` : `${shortNumber(p.value, b.unit)} of ${shortNumber(p.next, b.unit)} for ${TIER_NAMES[p.tier + 1]}`}
                    </p>
                  </div>
                  <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold', TIER_CHIP[p.tier])}>{TIER_NAMES[p.tier]}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200/70 dark:bg-white/10">
                  <div className={cn('h-full rounded-full transition-[width] duration-700', BAR[Math.min(3, p.tier + (p.next === null ? 0 : 1))])} style={{ width: `${p.pct}%` }} />
                </div>
                {isOpen && (
                  <p className="text-xs leading-relaxed text-zinc-500">
                    <b className="text-zinc-700 dark:text-zinc-300">{b.rule}.</b> Bronze {shortNumber(b.tiers[0], b.unit)}, silver {shortNumber(b.tiers[1], b.unit)}, gold {shortNumber(b.tiers[2], b.unit)}. Counted from {b.source.toLowerCase()}.
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
