import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { Resolution } from '@/lib/fun/festive';

export interface Suggestion { id: string; area: string; text: string; createdAt: string }

export interface NewYear {
  year: number;
  /** The suggestion box is open (20 December to 31 January). */
  open: boolean;
  mine: Resolution[];
  wall: { userId: string; name: string; avatarUrl: string | null; items: { text: string; done: boolean }[] }[];
  written: number;
  teamSize: number;
  mySuggestions: Suggestion[];
  suggestionCount: number;
  isAdmin: boolean;
  allSuggestions: (Suggestion & { name: string | null })[] | null;
}

export const NEW_YEAR_KEY = ['fun', 'new-year'] as const;

export function useNewYear(enabled = true) {
  return useQuery({
    queryKey: NEW_YEAR_KEY,
    enabled,
    queryFn: async (): Promise<NewYear> => {
      const res = await fetch('/api/fun/new-year');
      if (!res.ok) throw new Error((await errBody(res)).error);
      return ((await res.json()) as { data: NewYear }).data;
    },
    staleTime: 60_000,
  });
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error((await errBody(res)).error);
  return res.json();
}

export function useSaveResolutions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: Resolution[]) => send('/api/fun/new-year/resolutions', 'PUT', { items }),
    onSuccess: () => qc.invalidateQueries({ queryKey: NEW_YEAR_KEY }),
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useSendSuggestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { area: number; text: string; anonymous: boolean }) => send('/api/fun/new-year/suggestions', 'POST', v),
    onSuccess: () => qc.invalidateQueries({ queryKey: NEW_YEAR_KEY }),
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useRemoveSuggestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => send(`/api/fun/new-year/suggestions?id=${encodeURIComponent(id)}`, 'DELETE'),
    onSuccess: () => qc.invalidateQueries({ queryKey: NEW_YEAR_KEY }),
    onError: (e: Error) => toast.error(e.message),
  });
}
