import { useQuery } from '@tanstack/react-query';

export interface AwayPerson { userId: string; name: string; avatarUrl: string | null; half: boolean }

/** Who's on approved leave each day between two yyyy-MM-dd dates (names only, never the type or reason). */
export function useTeamAway(from: string, to: string) {
  return useQuery({
    queryKey: ['attendance', 'away', from, to],
    queryFn: async (): Promise<Record<string, AwayPerson[]>> => {
      const res = await fetch(`/api/attendance/away?from=${from}&to=${to}`);
      if (!res.ok) throw new Error('Could not load who is away');
      return ((await res.json()) as { data: { days: Record<string, AwayPerson[]> } }).data.days;
    },
    staleTime: 5 * 60_000,
  });
}
