'use client';

/** "Not mine? Ask to reassign": the assignee sends the task to Arun, who picks the right person. */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useEmployeeList } from '@/hooks/useTasks';

const field = 'w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-800 dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-violet-100';

export function ReassignRequest({ taskId }: { taskId: string }) {
  const qc = useQueryClient();
  const { data: employees = [] } = useEmployeeList();
  const [open, setOpen] = useState(false), [reason, setReason] = useState(''), [suggested, setSuggested] = useState(''), [busy, setBusy] = useState(false);
  const { data: pending } = useQuery({
    queryKey: ['reassign-request', taskId],
    queryFn: async (): Promise<{ id: string; mine: boolean } | null> => (await (await fetch(`/api/tasks/${taskId}/reassign-request`)).json()).data ?? null,
  });

  if (pending) return <p className="text-xs text-amber-700 dark:text-amber-300">Reassignment asked: waiting for Arun.</p>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-xs text-violet-700 underline dark:text-violet-300">Not mine? Ask to reassign</button>;

  const send = async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/tasks/${taskId}/reassign-request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, suggestedId: suggested || null }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not send the request.');
      toast.success('Sent to Arun. The task stays with you until he approves.');
      setOpen(false); setReason(''); setSuggested('');
      qc.invalidateQueries({ queryKey: ['reassign-request', taskId] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-gray-200 p-2 dark:border-violet-900/40">
      <p className="text-xs font-medium text-gray-700 dark:text-violet-200">Ask Arun to give this task to someone else</p>
      <textarea className={field} rows={2} placeholder="Why it is not yours" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Why this task is not yours" />
      <select className={field} value={suggested} onChange={(e) => setSuggested(e.target.value)} aria-label="Who should take it">
        <option value="">Who should take it? (optional)</option>
        {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select>
      <div className="flex gap-2">
        <button type="button" disabled={busy || reason.trim().length < 5} onClick={send} className="rounded-md bg-violet-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50">Send to Arun</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2.5 py-1 text-xs text-gray-600 dark:text-violet-300">Cancel</button>
      </div>
    </div>
  );
}
