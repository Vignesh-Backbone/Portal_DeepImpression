'use client';

import { useState } from 'react';

/** Approve / request changes. Posts once; the link stops working after an answer. */
export function ApproveForm({ token, sentTo, expiresAt }: { token: string; sentTo: string | null; expiresAt: string }) {
  const [mode, setMode] = useState<'choose' | 'changes'>('choose');
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'APPROVED' | 'CHANGES' | null>(null);

  async function send(decision: 'APPROVED' | 'CHANGES') {
    setError(null);
    if (decision === 'CHANGES' && feedback.trim().length < 3) { setError('Tell us what you would like changed.'); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/approve/${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision, name: name.trim() || undefined, feedback: feedback.trim() || undefined }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j as { error?: string }).error ?? 'Something went wrong. Please try again.');
      setDone(decision);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }

  if (done) {
    return (
      <div className="rounded-xl bg-emerald-50 p-5 text-center dark:bg-emerald-500/10">
        <p className="text-2xl">{done === 'APPROVED' ? '🎉' : '📝'}</p>
        <p className="mt-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">{done === 'APPROVED' ? 'Approved. Thank you!' : 'Thanks, your notes are with the team.'}</p>
        <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/70">You can close this page.</p>
      </div>
    );
  }

  const input = 'w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-white/5 dark:text-white';

  return (
    <div className="space-y-3 border-t border-black/5 pt-5 dark:border-white/10">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={sentTo ? `Your name (e.g. ${sentTo})` : 'Your name (optional)'} className={input} aria-label="Your name" />
      {mode === 'changes' && (
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={5} maxLength={3000} autoFocus placeholder="What would you like changed?" className={input} aria-label="What to change" />
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {mode === 'choose' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <button onClick={() => send('APPROVED')} disabled={busy} className="h-12 rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-60">{busy ? 'Sending…' : '✓ Approve'}</button>
          <button onClick={() => setMode('changes')} disabled={busy} className="h-12 rounded-xl border border-black/10 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50 disabled:opacity-60 dark:border-white/10 dark:text-white dark:hover:bg-white/5">Request changes</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <button onClick={() => setMode('choose')} disabled={busy} className="h-11 rounded-xl px-4 text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/5">Back</button>
          <button onClick={() => send('CHANGES')} disabled={busy} className="h-11 flex-1 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">{busy ? 'Sending…' : 'Send my notes'}</button>
        </div>
      )}
      <p className="text-center text-[11px] text-zinc-400">This link works once and expires on {new Date(expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.</p>
    </div>
  );
}
