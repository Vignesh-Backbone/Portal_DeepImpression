'use client';

/** On the task board: tells Arun (and admins) how many "not mine" requests wait for him, and people how many of theirs wait. */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

export function ReassignBanner() {
  const { data } = useQuery({
    queryKey: ['task-reassign', false],
    queryFn: async (): Promise<{ decider: boolean; items: unknown[] }> => (await (await fetch('/api/task-reassign')).json()).data,
    staleTime: 60_000,
  });
  if (!data?.items.length) return null;
  const n = data.items.length;
  return (
    <Link href="/tasks/reassign" className="mx-4 mb-2 block rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      {data.decider ? `${n} task${n === 1 ? '' : 's'} waiting for you to reassign` : `${n} of your reassignment request${n === 1 ? ' is' : 's are'} waiting for Arun`} →
    </Link>
  );
}
