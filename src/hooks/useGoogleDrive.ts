import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({})) as { data?: T; error?: string };
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong');
  return json.data as T;
}

interface FolderState { set: boolean; id?: string; name?: string | null; canAddFiles?: boolean; error?: string | null }
export interface DriveStatus {
  configured: boolean; serviceAccount: string | null; mode?: 'service' | 'oauth'; account?: string | null; oauthReady?: boolean;
  payslips?: FolderState; backups?: FolderState; finance?: FolderState; lastBackup?: { name: string; createdTime?: string } | null;
}

export const useDriveStatus = () => useQuery({ queryKey: ['drive', 'status'], queryFn: () => call<DriveStatus>('/api/admin/google/status'), staleTime: 30_000 });

export function useBackupNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => call<{ name: string; bytes: number; collections: number; documents: number; removedOld: number }>('/api/admin/backup', { method: 'POST' }),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ['drive'] }); toast.success(`Backup saved: ${r.documents} records from ${r.collections} collections.`, { duration: 8000 }); },
    onError: (e: Error) => toast.error(e.message, { duration: 9000 }),
  });
}

export function useDisconnectDrive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => call<{ disconnected: boolean }>('/api/admin/google/disconnect', { method: 'POST' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['drive'] }); toast.success('Google Drive disconnected. Files already in Drive were left where they are.'); },
    onError: (e: Error) => toast.error(e.message, { duration: 9000 }),
  });
}
