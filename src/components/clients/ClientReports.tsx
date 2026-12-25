'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format, formatDistanceToNow, parseISO } from 'date-fns';
import { Archive, BarChart3, Copy, Eye, FileSpreadsheet, FileText, KeyRound, Link2, Loader2, Plus, RotateCcw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { formatBytes } from '@/lib/taskMedia';
import { cn } from '@/lib/utils';

// The Reports tab on a client: each report is a dashboard (one HTML file and its Excel workbooks) kept as versions.
// The brand opens the published version through one private link that never changes.

type LinkState = 'LIVE' | 'OFF' | 'EXPIRED' | 'ARCHIVED' | 'NOTHING_PUBLISHED';
interface Version {
  id: string; number: number; dataUpTo: string | null; uploadedBy: string; uploadedAt: string;
  state: 'UPLOADING' | 'DRAFT' | 'PUBLISHED' | 'OLDER'; publishedAt: string | null; publishedBy: string | null;
  files: { name: string; kind: string; size: number }[]; previewUrl?: string;
}
interface Report {
  id: string; title: string; brand: string | null; archived: boolean; publishedVersionId: string | null;
  link: { state: LinkState; passwordRequired: boolean; turnedOff: boolean; expiresAt: string | null; lastOpenedAt: string | null; timesOpened: number; url?: string };
  versions: Version[];
}
interface Listing { enabled: boolean; canManage: boolean; reports: Report[] }

export const clientReportsKey = (clientId: string) => ['client-reports', clientId];
export const fetchClientReports = async (clientId: string): Promise<Listing> => {
  const r = await fetch(`/api/clients/${clientId}/reports`);
  if (!r.ok) throw new Error('Could not load the reports.');
  return r.json();
};

const LINK_LABEL: Record<LinkState, { text: string; tone: string }> = {
  LIVE: { text: 'Link is on', tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  OFF: { text: 'Link is turned off', tone: 'bg-gray-500/10 text-gray-600 dark:text-gray-300' },
  EXPIRED: { text: 'Link has expired', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  ARCHIVED: { text: 'Archived', tone: 'bg-gray-500/10 text-gray-600 dark:text-gray-300' },
  NOTHING_PUBLISHED: { text: 'Nothing published yet', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
};
const VERSION_LABEL: Record<Version['state'], { text: string; tone: string }> = {
  PUBLISHED: { text: 'Published: the client sees this', tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  DRAFT: { text: 'Draft', tone: 'bg-brand/10 text-brand dark:text-violet-300' },
  OLDER: { text: 'Older version', tone: 'bg-gray-500/10 text-gray-600 dark:text-gray-300' },
  UPLOADING: { text: 'Upload not finished', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-400' },
};

const card = 'bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40';
const btn = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-gray-200 dark:border-violet-900/50 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5 disabled:opacity-50';
const btnMain = 'inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-sm font-medium bg-brand text-white hover:bg-brand-hover disabled:opacity-60';
const input = 'h-9 px-3 rounded-lg border border-gray-300 dark:border-violet-900/50 bg-white dark:bg-surface-dark-2 text-sm text-gray-900 dark:text-white';

const monthLabel = (m: string | null) => m ? format(parseISO(`${m}-01`), 'MMMM yyyy') : null;

async function send(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : 'That did not work. Please try again.');
  return j;
}

export function ClientReports({ clientId, clientName }: { clientId: string; clientName: string }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: clientReportsKey(clientId), queryFn: () => fetchClientReports(clientId) });
  const refresh = () => qc.invalidateQueries({ queryKey: clientReportsKey(clientId) });
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ reportId: string; password: string } | null>(null);

  const add = async () => {
    setAdding(true);
    try { await send(`/api/clients/${clientId}/reports`, 'POST', { title, brand: clientName }); setTitle(''); await refresh(); toast.success('Report added. Upload its first version next.'); }
    catch (e) { toast.error((e as Error).message); } finally { setAdding(false); }
  };

  if (isLoading) return <div className={cn(card, 'h-40 animate-pulse')} />;
  const reports = data?.reports ?? [];
  const canManage = !!data?.canManage;

  return (
    <div className="space-y-4">
      <div className={cn(card, 'p-5')}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <p className="text-sm font-medium text-gray-900 dark:text-white">Reports for {clientName}</p>
            <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">A report is a dashboard file with its Excel workbooks. The client opens the published version through one private link that stays the same every month.</p>
          </div>
          <input className={cn(input, 'w-56')} placeholder="New report, e.g. Amazon P&L" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="Title of the new report" />
          <button type="button" className={btnMain} disabled={adding || !title.trim()} onClick={() => void add()}>{adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add report</button>
        </div>
      </div>

      {reports.length === 0 && (
        <div className={cn(card, 'border-dashed p-10 text-center')}>
          <BarChart3 className="w-9 h-9 mx-auto mb-3 text-gray-300 dark:text-violet-400/40" />
          <p className="text-sm font-medium text-gray-900 dark:text-white">No reports yet</p>
          <p className="text-sm text-gray-500 dark:text-violet-300/60 mt-1">Add one above, then upload the dashboard HTML and its Excel files.</p>
        </div>
      )}

      {reports.map((r) => (
        <ReportCard key={r.id} report={r} canManage={canManage} refresh={refresh}
          secret={secret?.reportId === r.id ? secret.password : null} onSecret={(password) => setSecret(password ? { reportId: r.id, password } : null)} />
      ))}
    </div>
  );
}

function ReportCard({ report: r, canManage, refresh, secret, onSecret }: { report: Report; canManage: boolean; refresh: () => Promise<void>; secret: string | null; onSecret: (p: string | null) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const link = LINK_LABEL[r.link.state];

  const change = async (what: string, body: Record<string, unknown>, done: string, ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    setBusy(what);
    try {
      const j = await send(`/api/client-reports/${r.id}`, 'PATCH', body);
      if (j.password) onSecret(j.password);
      await refresh(); toast.success(done);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const publish = async (v: Version) => {
    const back = v.state === 'OLDER';
    if (!window.confirm(back ? `Go back to version ${v.number}? The client will see it straight away at the same link.` : `Publish version ${v.number}? The client will see it straight away at the same link.`)) return;
    setBusy(v.id);
    try { await send(`/api/client-reports/versions/${v.id}/publish`, 'POST'); await refresh(); toast.success(`Version ${v.number} is now what the client sees.`); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); toast.success(`${what} copied.`); } catch { toast.error('Could not copy. Select the text and copy it by hand.'); } };

  return (
    <div className={cn(card, 'overflow-hidden', r.archived && 'opacity-70')}>
      <div className="p-5 flex flex-wrap items-center gap-3 border-b border-gray-100 dark:border-violet-900/25">
        <BarChart3 className="w-5 h-5 text-brand" />
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">{r.title}</p>
          {r.brand && <p className="text-xs text-gray-500 dark:text-violet-300/60">{r.brand}</p>}
        </div>
        <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium', link.tone)}>{link.text}</span>
        {canManage && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => void change('archive', { archived: !r.archived }, r.archived ? 'Report brought back.' : 'Report archived. Its link shows nothing now.', r.archived ? undefined : 'Archive this report? The client\'s link will stop showing it until you bring it back.')}>
            {r.archived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />} {r.archived ? 'Bring back' : 'Archive'}
          </button>
        )}
      </div>

      {/* The client's private link */}
      <div className="p-5 border-b border-gray-100 dark:border-violet-900/25 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-violet-300/60 flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5" /> Client link</p>
        {r.link.url ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-[220px] truncate text-xs px-3 py-2 rounded-lg bg-gray-50 dark:bg-surface-dark-2 text-gray-700 dark:text-gray-200">{r.link.url}</code>
            <button type="button" className={btn} onClick={() => void copy(r.link.url!, 'Link')}><Copy className="w-3.5 h-3.5" /> Copy link</button>
          </div>
        ) : <p className="text-sm text-gray-500 dark:text-violet-300/60">Only an admin or the account lead can see and manage the link.</p>}
        <p className="text-xs text-gray-500 dark:text-violet-300/60">
          {r.link.passwordRequired ? 'Password required' : 'Opens without a password'}
          {r.link.expiresAt ? ` · stops working on ${format(parseISO(r.link.expiresAt), 'd MMM yyyy')}` : ' · no expiry date'}
          {' · '}{r.link.timesOpened === 0 ? 'never opened' : `opened ${r.link.timesOpened} time${r.link.timesOpened === 1 ? '' : 's'}, last ${formatDistanceToNow(parseISO(r.link.lastOpenedAt!), { addSuffix: true })}`}
        </p>
        {secret && (
          <div className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-300 flex flex-wrap items-center gap-2">
            <KeyRound className="w-4 h-4" /> New password: <code className="font-semibold select-all">{secret}</code>
            <button type="button" className={btn} onClick={() => void copy(secret, 'Password')}><Copy className="w-3.5 h-3.5" /> Copy</button>
            <span className="text-xs">Copy it now and send it to the client separately from the link. It is not shown again.</span>
            <button type="button" className="text-xs underline ml-auto" onClick={() => onSecret(null)}>Hide</button>
          </div>
        )}
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} disabled={!!busy} onClick={() => void change('pw', { newPassword: true }, 'New password set. The old one no longer works.', r.link.passwordRequired ? 'Set a new password? The current one stops working.' : undefined)}><KeyRound className="w-3.5 h-3.5" /> Set a new password</button>
            {r.link.passwordRequired && <button type="button" className={btn} disabled={!!busy} onClick={() => void change('nopw', { passwordRequired: false }, 'The link now opens without a password.', 'Remove the password? Anyone who has the link will be able to open the report.')}>Remove password</button>}
            <button type="button" className={btn} disabled={!!busy} onClick={() => void change('off', { linkOff: !r.link.turnedOff }, r.link.turnedOff ? 'Link turned on.' : 'Link turned off.')}>{r.link.turnedOff ? 'Turn link on' : 'Turn off link'}</button>
            <button type="button" className={btn} disabled={!!busy} onClick={() => void change('new', { newLink: true }, 'New link made. The old link no longer works.', 'Make a new link? The old link stops working at once and the client needs the new one.')}>Make a new link</button>
            <label className="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">Expires
              <input type="date" className={cn(input, 'h-8 text-xs')} value={r.link.expiresAt ? format(parseISO(r.link.expiresAt), 'yyyy-MM-dd') : ''} disabled={!!busy}
                onChange={(e) => void change('exp', { expiresAt: e.target.value || null }, e.target.value ? 'Expiry date saved.' : 'Expiry date removed.')} />
            </label>
          </div>
        )}
      </div>

      {!r.archived && <UploadBox reportId={r.id} refresh={refresh} />}

      <ul className="divide-y divide-gray-100 dark:divide-violet-900/25">
        {r.versions.length === 0 && <li className="p-6 text-center text-sm text-gray-500 dark:text-violet-300/60">No versions yet.</li>}
        {r.versions.map((v) => {
          const label = VERSION_LABEL[v.state];
          return (
            <li key={v.id} className="px-5 py-3.5 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <p className="text-sm font-medium text-gray-900 dark:text-white">Version {v.number}{v.dataUpTo ? ` · data up to ${monthLabel(v.dataUpTo)}` : ''}</p>
                <p className="text-xs text-gray-500 dark:text-violet-300/60">Uploaded by {v.uploadedBy}, {format(parseISO(v.uploadedAt), 'd MMM yyyy, h:mm a')}{v.publishedAt ? ` · published ${format(parseISO(v.publishedAt), 'd MMM yyyy')}${v.publishedBy ? ` by ${v.publishedBy}` : ''}` : ''}</p>
                <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                  {v.files.map((f) => <span key={f.name} className="inline-flex items-center gap-1">{f.kind === 'html' ? <FileText className="w-3 h-3" /> : <FileSpreadsheet className="w-3 h-3" />}{f.name} ({formatBytes(f.size)})</span>)}
                </p>
              </div>
              <span className={cn('px-2.5 py-1 rounded-full text-xs font-medium', label.tone)}>{label.text}</span>
              {v.state !== 'UPLOADING' && <a className={btn} href={`/api/client-reports/versions/${v.id}/preview`} target="_blank" rel="noopener noreferrer"><Eye className="w-3.5 h-3.5" /> Preview</a>}
              {canManage && !r.archived && (v.state === 'DRAFT' || v.state === 'OLDER') && (
                <button type="button" className={btn} disabled={!!busy} onClick={() => void publish(v)}>
                  {busy === v.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : v.state === 'OLDER' ? <RotateCcw className="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />} {v.state === 'OLDER' ? 'Go back to this version' : 'Publish'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Upload a new version: the HTML and each Excel file go up separately, in pieces small enough for one request. */
function UploadBox({ reportId, refresh }: { reportId: string; refresh: () => Promise<void> }) {
  const pick = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [month, setMonth] = useState('');
  const [progress, setProgress] = useState<string | null>(null);

  const upload = async () => {
    try {
      setProgress('Starting…');
      const start = await send(`/api/client-reports/${reportId}/uploads`, 'POST', { files: files.map((f) => ({ name: f.name, size: f.size })), dataUpTo: month || undefined }) as
        { versionId: string; maxBytesPerRequest: number; files: { name: string; uploadUrl: string; parts: number }[] };
      for (let i = 0; i < files.length; i++) {
        const target = start.files[i];
        for (let p = 1; p <= target.parts; p++) {
          setProgress(`Uploading ${files[i].name}${target.parts > 1 ? ` (part ${p} of ${target.parts})` : ''}…`);
          const piece = files[i].slice((p - 1) * start.maxBytesPerRequest, p * start.maxBytesPerRequest);
          const res = await fetch(`${new URL(target.uploadUrl).pathname}?part=${p}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: piece });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Uploading ${files[i].name} failed.`);
        }
      }
      setProgress('Checking the files…');
      await send(`/api/client-reports/versions/${start.versionId}/finish`, 'POST');
      setFiles([]); setMonth(''); if (pick.current) pick.current.value = '';
      await refresh();
      toast.success('Uploaded as a draft. Preview it, then publish.');
    } catch (e) { toast.error((e as Error).message); await refresh(); } finally { setProgress(null); }
  };

  return (
    <div className="p-5 border-b border-gray-100 dark:border-violet-900/25 bg-gray-50/60 dark:bg-white/[0.02]">
      <div className="flex flex-wrap items-center gap-3">
        <input ref={pick} type="file" multiple accept=".html,.xlsx" className="text-xs text-gray-600 dark:text-gray-300 max-w-[260px]" aria-label="Dashboard HTML and Excel files"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))} disabled={!!progress} />
        <label className="inline-flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">Data up to
          <input type="month" className={cn(input, 'h-8 text-xs')} value={month} onChange={(e) => setMonth(e.target.value)} disabled={!!progress} />
        </label>
        <button type="button" className={btnMain} disabled={!!progress || files.length === 0} onClick={() => void upload()}>
          {progress ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Upload new version
        </button>
      </div>
      <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-2">{progress ?? 'Choose one .html file and its .xlsx workbooks together. It is saved as a draft: the client keeps seeing the published version until you publish.'}</p>
    </div>
  );
}
