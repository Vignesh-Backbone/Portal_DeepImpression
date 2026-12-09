'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, ExternalLink, FileSpreadsheet, Landmark, Loader2, Upload } from 'lucide-react';
import { financeFetch } from '@/hooks/useFinance';
import { PNL_FOLDERS } from '@/components/finance/pnl/folders';
import type { UploadKind } from '@/lib/finance/pnl/uploaders';

interface Last { fileName: string; from: string | null; to: string | null; account: string | null; by: string; at: string }
interface Mine { kinds: UploadKind[]; last: Partial<Record<UploadKind, Last | null>>; through: Partial<Record<UploadKind, string | null>>; accounts: string[] }

const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');

const TEXT: Record<UploadKind, { title: string; how: string; folder: string }> = {
  TALLY: { title: 'Tally Day Book', how: 'In Tally: Display → Day Book, set the period up to yesterday, then Export → Excel.', folder: PNL_FOLDERS.tally },
  BANK: { title: 'Bank statement', how: 'Download the statement from net banking as Excel or CSV (not PDF), one file per account.', folder: PNL_FOLDERS.bank },
};

/**
 * The weekly finance upload box. Shows only to the people an admin ticked for it (People → edit →
 * "Weekly finance uploads"): the Tally Day Book and/or the bank statements, due every Monday.
 */
export function WeeklyUploads() {
  const q = useQuery({ queryKey: ['my-finance-uploads'], queryFn: () => financeFetch<Mine>('/api/me/finance-uploads'), retry: false, staleTime: 60_000 });
  const mine = q.data;
  if (!mine?.kinds.length) return null;

  return (
    <section id="weekly-uploads" className="scroll-mt-24 rounded-2xl border border-black/10 bg-white px-5 py-4 dark:border-white/10 dark:bg-surface-dark-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Your weekly finance upload</h2>
        <p className="text-xs text-gray-400 dark:text-violet-300/45">Due every Monday, covering up to the day before</p>
      </div>
      <div className={mine.kinds.length > 1 ? 'mt-3 grid gap-3 md:grid-cols-2' : 'mt-3'}>
        {mine.kinds.map((k) => <Box key={k} kind={k} mine={mine} />)}
      </div>
    </section>
  );
}

function Box({ kind, mine }: { kind: UploadKind; mine: Mine }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [account, setAccount] = useState(mine.accounts[0] ?? '');
  const [busy, setBusy] = useState(false);
  const t = TEXT[kind];
  const last = mine.last[kind];
  const through = mine.through[kind];
  const Icon = kind === 'TALLY' ? Upload : Landmark;

  const send = async () => {
    if (!file || busy) return;
    const form = new FormData();
    form.append('file', file);
    form.append('kind', kind);
    if (kind === 'BANK') form.append('account', account.trim());
    setBusy(true);
    try {
      const r = await financeFetch<{ rows: number; replaced: number; from: string; to: string }>('/api/finance/pnl/upload', { method: 'POST', body: form });
      toast.success(`Uploaded: ${r.rows} ${kind === 'TALLY' ? 'vouchers' : 'transactions'} from ${day(r.from)} to ${day(r.to)}${r.replaced ? ` (replaced ${r.replaced} for those dates)` : ''}`);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await Promise.all([qc.invalidateQueries({ queryKey: ['my-finance-uploads'] }), qc.invalidateQueries({ queryKey: ['pnl'] })]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not upload that file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-100 p-4 dark:border-violet-900/30">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-brand" />
        <p className="text-sm font-medium text-gray-900 dark:text-white">{t.title}</p>
      </div>
      <p className="mt-1 flex items-start gap-1.5 text-xs text-gray-500 dark:text-violet-200/60">
        {through ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" /> : null}
        <span>
          {through ? <>The Desk has it up to <b className="font-semibold text-gray-700 dark:text-violet-100">{day(through)}</b>.</> : 'Nothing uploaded yet.'}
          {last ? <> Last file: {last.fileName}{last.account ? ` (${last.account})` : ''}, by {last.by} on {day(last.at)}.</> : null}
        </span>
      </p>
      <p className="mt-2 text-xs text-gray-400 dark:text-violet-300/45">{t.how} Uploading the same dates again replaces them, so nothing is counted twice.</p>

      {kind === 'BANK' && (
        <label className="mt-3 block text-xs font-medium text-gray-600 dark:text-violet-200/70">
          Bank account
          <input
            className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-brand dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white"
            list="my-bank-accounts" value={account} onChange={(e) => setAccount(e.target.value)} placeholder="HDFC Current"
          />
          <datalist id="my-bank-accounts">{mine.accounts.map((a) => <option key={a} value={a} />)}</datalist>
          <span className="mt-1 block font-normal text-gray-400 dark:text-violet-300/45">Use the same name every week.</span>
        </label>
      )}

      <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200/80 dark:hover:bg-white/5">
          <FileSpreadsheet className="h-4 w-4 shrink-0" /><span className="truncate">{file ? file.name : 'Choose an Excel or CSV file (up to 4 MB)'}</span>
        </button>
        <button type="button" onClick={send} disabled={!file || busy || (kind === 'BANK' && !account.trim())} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Upload
        </button>
      </div>
      <a href={t.folder} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline dark:text-violet-200">
        Keep a copy in the Drive folder<ExternalLink className="h-3 w-3" />
      </a>
    </div>
  );
}
