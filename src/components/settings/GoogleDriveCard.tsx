'use client';

import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AlertTriangle, CheckCircle2, Database, Loader2, LogIn, Unplug } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBackupNow, useDisconnectDrive, useDriveStatus } from '@/hooks/useGoogleDrive';

const OAUTH_STEPS = [
  'Sign in to console.cloud.google.com with the Google account whose Drive storage you want to use (for example your Gmail), create a project and turn on the "Google Drive API".',
  'Open "Google Auth platform" (or "OAuth consent screen") → set it up with User type "External" → add your email as the support email → Save. Under "Audience" press "Publish app" so the connection does not expire after 7 days. No Google review is needed for this permission.',
  'Open Credentials → Create credentials → OAuth client ID → Web application. Under "Authorized redirect URIs" add exactly: https://desk.deepimpression.in/api/admin/google/callback → Create. Copy the Client ID and Client secret.',
  'In Vercel → Settings → Environment Variables add GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET (mark the secret Sensitive). Redeploy.',
  'Come back here and press "Connect Google Drive". Sign in with the Google account that owns the storage and approve. The portal makes a folder "Deep Impression Portal" with Payslips, Backups and Finance inside, and can only see what it makes itself.',
];

const SERVICE_STEPS = [
  'Create a service account in Google Cloud and download its JSON key.',
  'Make a Shared Drive (needs Google Workspace), add the service account email as Content manager, and create folders Payslips, Backups and Finance.',
  'In Vercel set GOOGLE_SERVICE_ACCOUNT_JSON, PAYSLIP_DRIVE_FOLDER_ID, BACKUP_DRIVE_FOLDER_ID and FINANCE_DRIVE_FOLDER_ID, then redeploy.',
];

function FolderLine({ label, f }: { label: string; f?: { set: boolean; name?: string | null; canAddFiles?: boolean; error?: string | null } }) {
  if (!f?.set) return <p className="text-xs text-amber-600 dark:text-amber-400">{label}: folder id not set</p>;
  if (f.error) return <p className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {label}: {f.error}</p>;
  return <p className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400"><CheckCircle2 className="w-3.5 h-3.5" /> {label}: “{f.name}”{f.canAddFiles ? '' : ' (read-only: share it as Editor)'}</p>;
}

/** Admin: Google Drive for payslips (one file per employee, shared only with them) and weekly backups. */
export function GoogleDriveCard() {
  const status = useDriveStatus();
  const backup = useBackupNow();
  const disconnect = useDisconnectDrive();
  const [steps, setSteps] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const s = status.data;

  // Google sends the admin back to /settings?drive=connected or ?driveError=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('driveError')) setProblem(q.get('driveError'));
    if (q.get('drive') || q.get('driveError')) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  return (
    <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 px-5 py-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-white">Google Drive</p>
          <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">
            Payslips are saved in your Drive and shared only with each employee&apos;s own email, so no payslip file is kept on the portal. Also holds the weekly database backup and every Finance record (money in and out, receipts, regular payments).
          </p>
        </div>
        <span className={cn('text-xs font-medium px-2.5 py-1 rounded-full shrink-0', s?.configured ? 'bg-green-50 text-status-present dark:bg-green-900/20' : 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-violet-300/55')}>
          {status.isLoading ? 'Checking…' : s?.configured ? 'Connected' : 'Not connected'}
        </span>
      </div>

      {problem && <p className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {problem}</p>}

      {s?.configured && (
        <div className="space-y-1.5">
          <p className="text-xs text-gray-500 dark:text-violet-300/55">{s.mode === 'oauth' ? 'Connected account' : 'Service account'}: <span className="font-mono select-all">{s.account ?? s.serviceAccount ?? 'unknown'}</span></p>
          <FolderLine label="Payslips folder" f={s.payslips} />
          <FolderLine label="Backups folder" f={s.backups} />
          <FolderLine label="Finance folder" f={s.finance} />
          <p className="text-xs text-gray-500 dark:text-violet-300/55">
            Last backup: {s.lastBackup ? `${s.lastBackup.name}${s.lastBackup.createdTime ? ` (${format(parseISO(s.lastBackup.createdTime), 'd MMM yyyy, h:mm a')})` : ''}` : 'none yet. They run every Sunday morning.'}
          </p>
          <button type="button" disabled={backup.isPending} onClick={() => backup.mutate()} className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60">
            {backup.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />} Back up now
          </button>
          {s.mode === 'oauth' && (
            <div className="flex flex-wrap gap-3 pt-1">
              <a href="/api/admin/google/connect" className="text-xs font-medium text-brand hover:underline">Reconnect</a>
              <button type="button" disabled={disconnect.isPending} onClick={() => { if (confirm('Disconnect Google Drive? Files already in Drive stay there, but the portal cannot save new ones until you connect again.')) disconnect.mutate(); }} className="flex items-center gap-1 text-xs font-medium text-red-600 hover:underline disabled:opacity-60"><Unplug className="w-3 h-3" /> Disconnect</button>
            </div>
          )}
        </div>
      )}

      {!s?.configured && !status.isLoading && (
        <div className="space-y-3">
          {s?.oauthReady ? (
            <a href="/api/admin/google/connect" className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover"><LogIn className="w-3.5 h-3.5" /> Connect Google Drive</a>
          ) : (
            <p className="text-xs text-amber-600 dark:text-amber-400">Do the setup steps below first (they end with adding two settings in Vercel), then the Connect button appears here.</p>
          )}
          <div>
            <button type="button" onClick={() => setSteps((v) => !v)} className="text-sm font-medium text-brand hover:underline">{steps ? 'Hide setup steps' : 'Show setup steps'}</button>
            {steps && (
              <div className="mt-3 space-y-3">
                <ol className="space-y-2 list-decimal pl-5 text-sm text-gray-600 dark:text-violet-200/70">{OAUTH_STEPS.map((t) => <li key={t}>{t}</li>)}</ol>
                <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55">Or, with a Google Workspace Shared Drive instead:</p>
                <ol className="space-y-1 list-decimal pl-5 text-xs text-gray-500 dark:text-violet-300/55">{SERVICE_STEPS.map((t) => <li key={t}>{t}</li>)}</ol>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
