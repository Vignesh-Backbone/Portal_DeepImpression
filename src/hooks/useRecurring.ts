import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { RecurringInput } from '@/lib/recurringSchema';

export interface RecurringItem extends Omit<RecurringInput, 'description' | 'projectId' | 'assigneeId' | 'team' | 'dayOfMonth' | 'endDate'> {
  id: string;
  description: string | null; projectId: string | null; assigneeId: string | null; team: 'MARKETING' | 'DESIGN' | 'DEV' | 'KEY_ACCOUNTS' | 'OPS' | 'WAREHOUSE' | 'ADS' | null;
  dayOfMonth: number | null; endDate: string | null;
  createdById: string; createdAt: string;
  schedule: string;
  client: { id: string; name: string } | null;
  project: { id: string; name: string } | null;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  createdBy: { id: string; name: string } | null;
  canEdit: boolean;
  openTask: { id: string; humanId: string; title: string; status: string; recurringDay: string | null; skippedDays: number } | null;
  madeToday: boolean;
  recent: { day: string; taskId: string | null; skipped: string | null }[];
}

const KEY = ['recurring'] as const;

export function useRecurringList() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<RecurringItem[]> => {
      const r = await fetch('/api/recurring');
      if (!r.ok) throw new Error('Could not load recurring tasks');
      return ((await r.json()) as { data: RecurringItem[] }).data;
    },
  });
}

async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error((await errBody(r)).error ?? 'Something went wrong');
  return r.json() as Promise<{ data: { id?: string; madeToday?: boolean } }>;
}

export function useSaveRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<RecurringInput> }) => (id ? send(`/api/recurring/${id}`, 'PATCH', input) : send('/api/recurring', 'POST', input)),
    onSuccess: (r, v) => {
      qc.invalidateQueries({ queryKey: KEY });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast.success(v.id ? 'Saved' : r.data.madeToday ? "Set up — today's task is on the board" : 'Set up. It will appear on its next day.');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

export function useDeleteRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => send(`/api/recurring/${id}`, 'DELETE'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: KEY }); toast.success('Removed. Tasks it already made stay on the board.'); },
    onError: (e: Error) => toast.error(e.message),
  });
}
