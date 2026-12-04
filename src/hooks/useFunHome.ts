import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { DayState } from '@/lib/fun/home';

export interface FunHome {
  today: string;
  pixel: { closed: number; goal: number; level: 1 | 2 | 3 | 4; stage: string; overdue: number; sleepy: boolean };
  streak: { days: number; doneToday: boolean; week: { day: string; state: DayState }[] };
  birthdays: {
    today: { userId: string; name: string; avatarUrl: string | null; date: string; isMe: boolean; wishCount: number; iWished: boolean; wishes: { from: string; text: string | null }[] }[];
    next: { userId: string; name: string; avatarUrl: string | null; date: string; daysAway: number } | null;
  };
  thisOrThat: { week: string; a: string; b: string; counts: [number, number]; myChoice: number | null };
}

export const FUN_HOME_KEY = ['fun', 'home'] as const;

export function useFunHome() {
  return useQuery({
    queryKey: FUN_HOME_KEY,
    queryFn: async (): Promise<FunHome> => {
      const res = await fetch('/api/fun/home');
      if (!res.ok) throw new Error('Could not load');
      return ((await res.json()) as { data: FunHome }).data;
    },
    staleTime: 60_000,
  });
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await errBody(res)).error ?? 'Something went wrong');
  return res.json();
}

export function useVoteThisOrThat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (choice: 0 | 1) => post('/api/fun/vote', { choice }),
    onMutate: async (choice) => {
      await qc.cancelQueries({ queryKey: FUN_HOME_KEY });
      const prev = qc.getQueryData<FunHome>(FUN_HOME_KEY);
      if (prev) {
        const counts = [...prev.thisOrThat.counts] as [number, number];
        if (prev.thisOrThat.myChoice === 0 || prev.thisOrThat.myChoice === 1) counts[prev.thisOrThat.myChoice]--;
        counts[choice]++;
        qc.setQueryData<FunHome>(FUN_HOME_KEY, { ...prev, thisOrThat: { ...prev.thisOrThat, counts, myChoice: choice } });
      }
      return { prev };
    },
    onError: (e: Error, _c, ctx) => { if (ctx?.prev) qc.setQueryData(FUN_HOME_KEY, ctx.prev); toast.error(e.message); },
    onSettled: () => qc.invalidateQueries({ queryKey: FUN_HOME_KEY }),
  });
}

export function useSendWish() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: string; text?: string }) => post('/api/fun/wish', v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: FUN_HOME_KEY }); toast.success('Wish sent 🎉'); },
    onError: (e: Error) => toast.error(e.message),
  });
}
