'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Loader2, Mail, Send, XCircle } from 'lucide-react';

interface Setup { configured: boolean; host: string | null; port: number; secure: boolean; user: string | null; from: string; hasPassword: boolean }

/** Settings → Integrations: how the portal sends email, with a real test button. */
export function EmailCard() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'email-setup'],
    queryFn: async (): Promise<Setup> => ((await (await fetch('/api/admin/email/status')).json()) as { data: Setup }).data,
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const preview = async (slot: 'morning' | 'evening') => {
    setBusy(true); setResult(null);
    try {
      const r = await fetch(`/api/admin/email/report-preview?slot=${slot}`, { method: 'POST' });
      const j = (await r.json()) as { data?: { ok: boolean; sentTo?: string; error?: string }; error?: string };
      if (j.data?.ok) setResult({ ok: true, text: `The ${slot} report was sent to ${j.data.sentTo}.` });
      else setResult({ ok: false, text: j.data?.error ?? j.error ?? 'The report could not be sent.' });
    } catch { setResult({ ok: false, text: 'Could not reach the portal. Try again.' }); }
    finally { setBusy(false); }
  };

  const test = async () => {
    setBusy(true); setResult(null);
    try {
      const r = await fetch('/api/admin/email/test', { method: 'POST' });
      const j = (await r.json()) as { data?: { ok: boolean; sentTo?: string; error?: string }; error?: string };
      if (j.data?.ok) setResult({ ok: true, text: `Sent to ${j.data.sentTo}. Check your inbox (and spam, the first time).` });
      else setResult({ ok: false, text: j.data?.error ?? j.error ?? 'The test could not be sent.' });
    } catch { setResult({ ok: false, text: 'Could not reach the portal. Try again.' }); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white px-5 py-4 dark:border-violet-900/40 dark:bg-surface-dark-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-black/10 p-0.5 dark:border-white/10">
            <span className="flex size-full items-center justify-center rounded-md bg-gradient-to-br from-rose-500 to-orange-500 text-white"><Mail className="size-4" /></span>
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Email</p>
            <p className="mt-0.5 text-xs text-gray-400 dark:text-violet-300/45">Password resets, leave and regularization decisions, payslips.</p>
            {isLoading ? <p className="mt-2 text-xs text-gray-400">Checking…</p> : data && (
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
                <dt className="text-gray-400">Server</dt><dd className="truncate text-gray-700 dark:text-violet-200/80">{data.host ? `${data.host}:${data.port}${data.secure ? ' (secure)' : ''}` : 'Not set'}</dd>
                <dt className="text-gray-400">Account</dt><dd className="truncate text-gray-700 dark:text-violet-200/80">{data.user ?? 'Not set'}{data.user && !data.hasPassword ? ' · no password' : ''}</dd>
                <dt className="text-gray-400">Sends as</dt><dd className="truncate text-gray-700 dark:text-violet-200/80">{data.from}</dd>
              </dl>
            )}
          </div>
        </div>
        <button onClick={test} disabled={busy || !data?.configured} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send test email to me
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 text-xs dark:border-violet-900/30">
        <span className="text-gray-500 dark:text-violet-300/55">Admin daily report (working days, 10:30 am and 7:30 pm):</span>
        <button onClick={() => preview('morning')} disabled={busy || !data?.configured} className="rounded-lg border border-gray-200 px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-violet-900/40 dark:text-violet-200">Email me the morning report</button>
        <button onClick={() => preview('evening')} disabled={busy || !data?.configured} className="rounded-lg border border-gray-200 px-2.5 py-1 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-violet-900/40 dark:text-violet-200">Email me the evening report</button>
      </div>
      {result && (
        <p className={result.ok ? 'mt-3 flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300'}>
          {result.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}{result.text}
        </p>
      )}
      {data && !data.configured && <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">Email is not fully set up: SMTP_HOST, SMTP_USER and SMTP_PASS are needed in Vercel.</p>}
    </div>
  );
}
