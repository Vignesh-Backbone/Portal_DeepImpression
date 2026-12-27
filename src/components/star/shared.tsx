'use client';

import { useQuery } from '@tanstack/react-query';
import { cn, getInitials } from '@/lib/utils';
import type { StarScore } from '@/lib/starOfMonth';

export interface StarData {
  month: string; today: string; over: boolean; trial: boolean; judge: boolean; competes: boolean;
  winner: { id: string; name: string; avatarUrl: string | null; why: string; reason: string | null; by: string } | null;
  top: { id: string; name: string; avatarUrl: string | null; rank: number; total: number }[];
  me: StarScore | null; scores: StarScore[] | null;
  backboneWins: { id: string; personName: string; date: string; title: string; createdByName: string }[];
  past: { month: string; name: string; why: string; avatarUrl: string | null }[];
}

export const useStar = (month = '') => useQuery({
  queryKey: ['star', month],
  queryFn: async (): Promise<StarData> => {
    const r = await fetch(`/api/star${month ? `?month=${month}` : ''}`), j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? 'Could not load the scores.');
    return j.data;
  },
  staleTime: 5 * 60_000, retry: 1,
});

export function Face({ p, size = 'size-8' }: { p: { name: string; avatarUrl: string | null }; size?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-violet-100 text-[11px] font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-200', size)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.avatarUrl ? <img src={p.avatarUrl} alt="" className="size-full object-cover" /> : getInitials(p.name)}
    </span>
  );
}
