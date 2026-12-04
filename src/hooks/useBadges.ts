import { useQuery } from '@tanstack/react-query';
import type { BadgeProgress } from '@/lib/fun/badges';

export interface BadgesResponse {
  userId:    string;
  badges:    BadgeProgress[];
  workingOn: { id: string; humanId: string; title: string } | null;
}

/** Someone's badges (default: me) and what they're working on. */
export function useBadges(userId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ['fun', 'badges', userId ?? 'me'],
    queryFn: async (): Promise<BadgesResponse> => {
      const res = await fetch(`/api/fun/badges${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`);
      if (!res.ok) throw new Error('Could not load badges');
      return ((await res.json()) as { data: BadgesResponse }).data;
    },
    staleTime: 5 * 60_000,
    enabled,
  });
}
