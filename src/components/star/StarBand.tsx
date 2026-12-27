'use client';

import Link from 'next/link';
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { monthTitle } from '@/lib/starOfMonth';
import { Face, useStar } from '@/components/star/shared';

/** On everyone's dashboard: the latest Star of the Month and who is leading this month. */
export function StarBand() {
  const { data, isLoading, isError } = useStar();
  const last = data?.past[0];
  return (
    <div className="mt-4 rounded-xl bg-gradient-to-r from-[#1E1850] via-[#2B246D] to-[#4B3FB5] p-4 text-white">
      <div className="flex flex-wrap items-center gap-2">
        <Crown className="h-4 w-4 text-amber-300" /><p className="text-sm font-semibold">Star of the Month</p>
        <Link href="/star" className="ml-auto text-xs font-medium text-amber-200 hover:underline">See the scores and how they work</Link>
      </div>
      {last && <div className="mt-3 flex items-center gap-3 rounded-lg bg-white/10 p-3 ring-1 ring-amber-300/70">
        <Face p={last} size="size-10" /><div className="min-w-0"><p className="text-sm font-semibold">{last.name} · {monthTitle(last.month)}</p><p className="text-xs text-indigo-100/80">{last.why}</p></div>
      </div>}
      {isLoading || isError || !data ? <p className="mt-2 text-sm text-indigo-100/80">{isLoading ? 'Loading…' : 'Could not load the scores just now.'}</p> : <>
        <p className="mt-3 text-xs text-indigo-100/80">Leading in {monthTitle(data.month)} so far{data.trial ? ' (trial month, no winner)' : ''}</p>
        {data.top.length ? <div className="mt-2 flex flex-wrap gap-3">
          {data.top.map((e) => <div key={e.id} className={cn('flex min-w-[180px] flex-1 items-center gap-3 rounded-lg bg-white/10 p-3')}>
            <span className="text-xs font-bold text-amber-200">#{e.rank}</span><Face p={e} size="size-9" /><p className="min-w-0 truncate text-sm font-semibold">{e.name}</p><span className="ml-auto text-xl font-bold tabular-nums">{e.total}</span>
          </div>)}
        </div> : <p className="mt-1 text-sm text-indigo-100/80">Nobody has enough tasks due yet this month.</p>}
        {data.competes && data.me && <p className="mt-2 text-xs text-indigo-100/80">You: {data.me.points.total} of 100{data.me.qualified ? '' : ' (you need 5 tasks due to qualify)'}</p>}
      </>}
    </div>
  );
}
