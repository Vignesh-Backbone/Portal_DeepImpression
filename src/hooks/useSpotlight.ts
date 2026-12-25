import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { SpotItem } from '@/lib/spotlight';

export const SPOTLIGHT_KEY = ['spotlight'] as const;

export function useSpotlight(enabled = true) {
  return useQuery({
    enabled,
    queryKey: SPOTLIGHT_KEY,
    queryFn: async (): Promise<{ items: SpotItem[]; canManage: boolean }> => {
      const res = await fetch('/api/spotlight');
      if (!res.ok) throw new Error((await errBody(res)).error);
      return ((await res.json()) as { data: { items: SpotItem[]; canManage: boolean } }).data;
    },
    staleTime: 60_000,
  });
}

export interface NewSpot { title: string; date: string; time: string; kind: 'event' | 'deadline'; note: string; link: string; clients: boolean }

export function useAddSpot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: NewSpot) => {
      const res = await fetch('/api/spotlight', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      if (!res.ok) throw new Error((await errBody(res)).error);
    },
    onSuccess: () => { toast.success('Added to the top of Home.'); return qc.invalidateQueries({ queryKey: SPOTLIGHT_KEY }); },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRemoveSpot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/spotlight?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await errBody(res)).error);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: SPOTLIGHT_KEY }),
    onError: (e: Error) => toast.error(e.message),
  });
}
