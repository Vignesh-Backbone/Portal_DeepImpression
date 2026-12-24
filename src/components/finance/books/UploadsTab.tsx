'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { financeFetch } from '@/hooks/useFinance';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Trash2, Upload, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BTN, BTN_GHOST, INPUT, inr } from '@/components/finance/ui';
import { CARD, HEAD, TD, TH, dayName, monthLong, useBooksAction, type BooksData } from './useBooks';

const KIND: Record<string, string> = { BANK: 'Bank statement', PAYROLL: 'Salary register', TALLY: 'Tally Day Book' };

interface Item {
  key: number; file: File; state: 'busy' | 'done' | 'failed' | 'ask';
  text: string; warn?: string[]; need?: 'month' | 'account'; answer: string;
}
type Reply = { data?: Record<string, unknown>; error?: string; need?: 'month' | 'account' };

function describe(d: Record<string, unknown>): { text: string; warn?: string[] } {
  const n = (k: string) => Number(d[k] ?? 0), s = (k: string) => String(d[k] ?? '');
  const again = n('replaced') ? ` It replaced ${n('replaced')} earlier row${n('replaced') === 1 ? '' : 's'} for the same period.` : '';
  if (d.kind === 'BANK') return { text: `Bank statement · ${s('account')} · ${n('rows')} lines, ${dayName(s('from'))} to ${dayName(s('to'))}. Closing balance ${inr(d.closing as number | null)}.${d.checked ? " Checked against the bank's own totals." : ''}${again}` };
  if (d.kind === 'PAYROLL') return { text: `Salary register · ${monthLong(s('month'))} · ${n('rows')} people, net pay ${inr(n('net'))}.${again}`, warn: (d.problems as string[] | undefined)?.length ? (d.problems as string[]) : undefined };
  return { text: `Tally Day Book · ${n('rows')} vouchers, ${dayName(s('from'))} to ${dayName(s('to'))}.${n('skipped') ? ` ${n('skipped')} rows without an amount were skipped.` : ''}${again}` };
}

type UploadsData = Pick<BooksData, 'uploads'> & { accounts: { account: string }[] };

/** For someone with "upload only": the same box, and the files they uploaded themselves. */
export function MyUploads() {
  const { data, isLoading } = useQuery({ queryKey: ['books', 'mine'], queryFn: () => financeFetch<UploadsData>('/api/finance/books/upload?mine=1') });
  if (isLoading || !data) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>;
  return <UploadsTab data={data} own />;
}

export function UploadsTab({ data, own }: { data: UploadsData; own?: boolean }) {
  const qc = useQueryClient();
  const act = useBooksAction();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const patch = (key: number, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function send(item: Item, answer?: string) {
    patch(item.key, { state: 'busy', text: 'Reading…' });
    const form = new FormData();
    form.set('file', item.file);
    if (answer && item.need) form.set(item.need, answer);
    try {
      const res = await fetch('/api/finance/books/upload', { method: 'POST', body: form });
      const json = await res.json().catch(() => ({})) as Reply;
      if (res.status === 422 && json.need) { patch(item.key, { state: 'ask', need: json.need, text: json.error ?? 'One more detail is needed.' }); return; }
      if (!res.ok || !json.data) { patch(item.key, { state: 'failed', text: json.error ?? 'Could not read that file.' }); return; }
      patch(item.key, { state: 'done', ...describe(json.data) });
    } catch { patch(item.key, { state: 'failed', text: 'The upload did not go through. Check your connection and try again.' }); }
  }

  async function take(files: FileList | File[]) {
    const fresh: Item[] = [...files].map((file, i) => ({ key: Date.now() + i, file, state: 'busy', text: 'Waiting…', answer: '' }));
    if (!fresh.length) return;
    setItems((xs) => [...fresh, ...xs]);
    for (const it of fresh) await send(it); // one at a time, so two files for the same period cannot cross
    await qc.invalidateQueries({ queryKey: ['books'] });
  }

  return (
    <div className="space-y-5">
      <div
        className={cn('rounded-xl border-2 border-dashed p-8 text-center transition-colors', over ? 'border-brand bg-violet-50 dark:bg-violet-500/10' : 'border-gray-300 bg-white dark:border-violet-900/50 dark:bg-surface-dark-3')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}
      >
        <FileSpreadsheet className="mx-auto h-8 w-8 text-brand" />
        <p className="mt-3 text-sm font-medium text-gray-900 dark:text-white">Drop files here, several at once if you like</p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-gray-500 dark:text-violet-300/55">Bank statements (Excel or CSV from net banking), Razorpay salary registers and the Tally Day Book. The Desk tells which is which, and a newer file for the same period replaces the older one, so nothing is counted twice.</p>
        <button className={cn(BTN, 'mt-4')} onClick={() => input.current?.click()}><Upload className="h-4 w-4" /> Choose files</button>
        <input ref={input} type="file" multiple accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { if (e.target.files) void take(e.target.files); e.target.value = ''; }} />
      </div>

      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((it) => (
            <li key={it.key} className={cn(CARD, 'flex items-start gap-3')}>
              {it.state === 'busy' ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-brand" /> : it.state === 'done' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" /> : it.state === 'ask' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium text-gray-900 dark:text-white">{it.file.name}</p>
                <p className={cn('mt-0.5', it.state === 'failed' ? 'text-red-600' : 'text-gray-600 dark:text-violet-200/70')}>{it.text}</p>
                {it.warn?.map((w) => <p key={w} className="mt-1 text-xs text-amber-700 dark:text-amber-400">Check: {w}</p>)}
                {it.state === 'ask' && (
                  <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (it.answer) void send(it, it.answer).then(() => qc.invalidateQueries({ queryKey: ['books'] })); }}>
                    {it.need === 'month'
                      ? <input type="month" className={cn(INPUT, 'w-44')} value={it.answer} onChange={(e) => patch(it.key, { answer: e.target.value })} required />
                      : <input className={cn(INPUT, 'w-56')} placeholder="HDFC Current" list="bank-accounts" value={it.answer} onChange={(e) => patch(it.key, { answer: e.target.value })} required />}
                    <button type="submit" className={BTN} disabled={!it.answer}>Save</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <datalist id="bank-accounts">{data.accounts.map((a) => <option key={a.account} value={a.account} />)}</datalist>

      <div className={cn(CARD, 'overflow-x-auto p-0')}>
        <p className={cn(HEAD, 'px-4 pt-4')}>{own ? 'What you uploaded' : 'Uploaded so far'}</p>
        {data.uploads.length === 0 ? <p className="px-4 py-6 text-sm text-gray-400">Nothing yet.</p> : (
          <table className="mt-2 w-full min-w-[720px]">
            <thead><tr className="border-b border-gray-100 dark:border-violet-900/30"><th className={TH}>Document</th><th className={TH}>Covers</th><th className={cn(TH, 'text-right')}>Rows</th><th className={TH}>Uploaded</th><th className={TH} /></tr></thead>
            <tbody>
              {data.uploads.map((u) => (
                <tr key={u.id} className="border-b border-gray-50 last:border-0 dark:border-violet-900/20">
                  <td className={cn(TD, 'max-w-[15rem]')}><p className="font-medium text-gray-900 dark:text-white">{KIND[u.kind] ?? u.kind}{u.account ? ` · ${u.account}` : ''}</p><p className="truncate text-xs text-gray-400" title={u.fileName}>{u.fileName}</p></td>
                  <td className={cn(TD, 'whitespace-nowrap')}>{u.kind === 'PAYROLL' && u.month ? monthLong(u.month) : `${dayName(u.from)} to ${dayName(u.to)}`}</td>
                  <td className={cn(TD, 'text-right tabular-nums')}>{u.rows}</td>
                  <td className={cn(TD, 'whitespace-nowrap')}>{u.by} · {dayName(u.at.slice(0, 10))}</td>
                  <td className={cn(TD, 'whitespace-nowrap text-right')}>
                    {u.hasFile && <a className={cn(BTN_GHOST, 'mr-1 px-2 py-1 text-xs')} href={`/api/finance/books/upload?id=${u.id}`}><Download className="h-3.5 w-3.5" /> File</a>}
                    <button className={cn(BTN_GHOST, 'px-2 py-1 text-xs text-red-600')} disabled={act.isPending} onClick={() => { if (confirm(`Remove "${u.fileName}"? The ${u.rows} rows it added are taken out of Finance. You can upload it again any time.`)) act.mutate({ url: `/api/finance/books/upload?id=${u.id}`, method: 'DELETE', ok: 'Removed' }); }}><Trash2 className="h-3.5 w-3.5" /> Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
