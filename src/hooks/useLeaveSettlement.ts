import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errBody } from '@/lib/errBody';
import type { SettlementView, SettleOutcome } from '@/lib/leaveSettlement';

/** Admin: everyone's leave balance at the end of an accounting year. */
export function useLeaveSettlement(fiscalYear: number) {
  return useQuery({
    queryKey: ['leave-settlement', fiscalYear],
    queryFn: async (): Promise<SettlementView> => {
      const res = await fetch(`/api/admin/leave/settlement?year=${fiscalYear}`);
      if (!res.ok) throw new Error((await errBody(res)).error);
      return (await res.json() as { data: SettlementView }).data;
    },
    staleTime: 1000 * 30,
  });
}

/** Admin: carry forward or cash out each person's balance. */
export function useSettleLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { fiscalYear: number; payMonth: number; payYear: number; entries: { userId: string; cashOutDays: number }[] }): Promise<SettleOutcome[]> => {
      const res = await fetch('/api/admin/leave/settlement', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error((await errBody(res)).error);
      return (await res.json() as { data: SettleOutcome[] }).data;
    },
    onSuccess: (results) => {
      qc.invalidateQueries({ queryKey: ['leave-settlement'] });
      qc.invalidateQueries({ queryKey: ['leaves'] });
      const skipped = results.filter((r) => r.skipped);
      if (skipped.length) toast.warning(`${skipped.length} not changed: ${skipped.map((r) => `${r.name} (${r.skipped})`).join('; ')}`);
      else toast.success('Year-end leave saved.');
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
