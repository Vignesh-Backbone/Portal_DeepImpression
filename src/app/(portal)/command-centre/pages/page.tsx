'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUIStore } from '@/store/useUIStore';

interface Brand { slug: string; label: string; source: string; /** made by the Desk when no page is saved */ automatic: boolean; saved: string | null }

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/5';
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Admins: the page behind each brand's full dashboard, kept on Google Drive and served by the Desk (no Netlify). */
export default function DashboardPagesPage() {
  const { setPageTitle } = useUIStore();
  useEffect(() => { setPageTitle('Dashboard pages'); }, [setPageTitle]);
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ['market-pages'],
    queryFn: async () => {
      const r = await fetch('/api/command-centre/pages');
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not load the pages.');
      return j.brands as Brand[];
    },
  });
  const [slug, setSlug] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    if (!slug || !file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    fd.append('slug', slug); fd.append('file', file);
    const r = await fetch('/api/command-centre/pages', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: j.error ?? 'Saving failed.' }); return; }
    setMsg({ ok: true, text: `${j.replaced ? 'Replaced' : 'Saved'} the page for ${data?.find((b) => b.slug === slug)?.label ?? slug}.` });
    setFile(null);
    qc.invalidateQueries({ queryKey: ['market-pages'] });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Dashboard pages</h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-violet-300/55">
          Each brand&apos;s full dashboard is one page kept on Google Drive. The Desk adds the daily figures when a client or KAM opens it. Saving a page takes its public feed address out first.
        </p>
      </div>
      <div className={card}>
        {isLoading ? <p className="text-sm text-gray-500">Loading…</p> : error ? <p className="text-sm text-red-600">{(error as Error).message}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-gray-500"><th className="py-1">Brand</th><th className="py-1">Daily figures from</th><th className="py-1">Page on Drive</th></tr></thead>
            <tbody>
              {(data ?? []).map((b) => (
                <tr key={b.slug} className="border-t border-gray-100 dark:border-white/10">
                  <td className="py-2 font-medium text-gray-900 dark:text-white">{b.label}</td>
                  <td className="py-2 text-gray-600 dark:text-violet-200">{b.source}</td>
                  <td className="py-2">{b.saved ? <span className="text-emerald-700 dark:text-emerald-300">Saved {when(b.saved)}</span> : b.automatic ? <span className="text-gray-600 dark:text-violet-200">Made by the Desk (nothing to save)</span> : <span className="text-red-600">Not saved: the dashboard does not open</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className={card}>
        <h2 className="mb-2 font-medium text-gray-900 dark:text-white">Save a page</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Brand" className="rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-white/10 dark:bg-transparent" value={slug} onChange={(e) => setSlug(e.target.value)}>
            <option value="">Brand…</option>
            {(data ?? []).map((b) => <option key={b.slug} value={b.slug}>{b.label}</option>)}
          </select>
          <input aria-label="Page file" type="file" accept=".html,text/html" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button disabled={!slug || !file || busy} onClick={save} className="rounded-lg bg-[#2B236C] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save to Drive'}</button>
        </div>
        {msg ? <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p> : null}
      </div>
    </div>
  );
}
