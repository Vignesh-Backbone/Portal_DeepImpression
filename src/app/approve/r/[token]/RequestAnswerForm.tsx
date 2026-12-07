'use client';

import { useEffect, useState } from 'react';

type Decision = 'APPROVED' | 'REJECTED' | 'CHANGES';
const CHOICES: { id: Decision; label: string; tone: string }[] = [
  { id: 'APPROVED', label: '✓ Approve', tone: 'bg-emerald-600 text-white hover:bg-emerald-700 border-emerald-600' },
  { id: 'CHANGES', label: 'Ask for changes', tone: 'bg-white text-zinc-800 hover:bg-zinc-50 border-black/10 dark:bg-transparent dark:text-white dark:border-white/10' },
  { id: 'REJECTED', label: 'Reject', tone: 'bg-white text-rose-700 hover:bg-rose-50 border-rose-200 dark:bg-transparent dark:text-rose-300 dark:border-rose-500/30' },
];

/**
 * The brand's answer: pick approve / changes / reject, say who you are, prove the email with a code
 * (or give a WhatsApp number, recorded but not checked), and send. Works once.
 */
export function RequestAnswerForm(props: { token: string; title: string; expiresAt: string; suggestedName: string | null; suggestedEmail: string | null; suggestedPhone: string | null }) {
  const { token } = props;
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState('');
  const [name, setName] = useState(props.suggestedName ?? '');
  const [method, setMethod] = useState<'email' | 'whatsapp'>(props.suggestedEmail || !props.suggestedPhone ? 'email' : 'whatsapp');
  const [email, setEmail] = useState(props.suggestedEmail ?? '');
  const [phone, setPhone] = useState(props.suggestedPhone ?? '');
  const [code, setCode] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'code' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ decision: Decision; at: string } | null>(null);

  // Count the open (a script run, so link previews don't count)
  useEffect(() => { void fetch(`/api/approve-request/${encodeURIComponent(token)}/seen`, { method: 'POST' }).catch(() => {}); }, [token]);

  const post = async (path: string, body: unknown) => {
    const r = await fetch(`/api/approve-request/${encodeURIComponent(token)}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j as { error?: string }).error ?? 'Something went wrong. Please try again.');
    return (j as { data: Record<string, unknown> }).data;
  };

  async function sendCode() {
    setError(null); setBusy('code');
    try {
      const d = await post('/otp', { email: email.trim() });
      setCodeSentTo(String(d.sentTo)); setCode('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function submit() {
    setError(null);
    if (!decision) { setError('Choose an answer first.'); return; }
    if (decision !== 'APPROVED' && comment.trim().length < 3) { setError('Please add a short note saying why.'); return; }
    if (name.trim().length < 2) { setError('Enter your name.'); return; }
    if (method === 'email' && !codeSentTo) { setError('Press "Send code" and enter the code from your email.'); return; }
    if (method === 'email' && !/^\d{6}$/.test(code.trim())) { setError('Enter the 6-digit code from your email.'); return; }
    setBusy('send');
    try {
      const d = await post('', { decision, comment: comment.trim() || undefined, name: name.trim(), method, email: method === 'email' ? email.trim() : undefined, code: method === 'email' ? code.trim() : undefined, phone: method === 'whatsapp' ? phone.trim() : undefined });
      setDone({ decision, at: String(d.at) });
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  if (done) {
    const when = new Date(done.at).toLocaleString('en-IN', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
    return (
      <div className="rounded-xl bg-emerald-50 p-5 text-center dark:bg-emerald-500/10">
        <p className="text-2xl">{done.decision === 'APPROVED' ? '🎉' : '📝'}</p>
        <p className="mt-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          {done.decision === 'APPROVED' ? 'Approved. Thank you!' : done.decision === 'REJECTED' ? 'Your answer (rejected) was sent to the team.' : 'Thanks, your notes are with the team.'}
        </p>
        <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-300/70">Recorded on {when}.{method === 'email' ? ' A confirmation is on its way to your email.' : ''} You can close this page.</p>
      </div>
    );
  }

  const input = 'w-full rounded-xl border border-black/10 bg-white px-3 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30 dark:border-white/10 dark:bg-white/5 dark:text-white';
  const tab = (on: boolean) => `flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${on ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/10 dark:text-white' : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-white'}`;

  return (
    <div className="space-y-4 border-t border-black/5 pt-5 dark:border-white/10">
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Your answer</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {CHOICES.map((c) => (
            <button key={c.id} type="button" onClick={() => { setDecision(c.id); setError(null); }}
              className={`h-12 rounded-xl border text-sm font-semibold transition-all ${c.tone} ${decision === c.id ? 'ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-[#15121f]' : decision ? 'opacity-50' : ''}`}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {decision && (
        <>
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={decision === 'APPROVED' ? 2 : 4} maxLength={3000}
            placeholder={decision === 'APPROVED' ? 'Any note (optional)' : decision === 'REJECTED' ? 'Why are you rejecting it?' : 'What would you like changed?'} className={input} aria-label="Note" />

          <div className="space-y-3 rounded-xl bg-zinc-50 p-4 dark:bg-white/5">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Who is answering</p>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Your full name" className={input} aria-label="Your name" autoComplete="name" />
            <div className="flex gap-1 rounded-xl bg-zinc-200/60 p-1 dark:bg-white/5">
              <button type="button" className={tab(method === 'email')} onClick={() => { setMethod('email'); setError(null); }}>Confirm by email</button>
              <button type="button" className={tab(method === 'whatsapp')} onClick={() => { setMethod('whatsapp'); setError(null); }}>I use WhatsApp only</button>
            </div>
            {method === 'email' ? (
              <>
                <div className="flex gap-2">
                  <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setCodeSentTo(null); }} maxLength={200} placeholder="you@company.com" className={input} aria-label="Your email" autoComplete="email" />
                  <button type="button" onClick={sendCode} disabled={busy !== null || !email.trim()} className="shrink-0 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50">
                    {busy === 'code' ? 'Sending…' : codeSentTo ? 'Resend' : 'Send code'}
                  </button>
                </div>
                {codeSentTo && (
                  <>
                    <p className="text-xs text-zinc-500">We emailed a 6-digit code to {codeSentTo}. Check spam if it isn&apos;t there in a minute.</p>
                    <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" className={`${input} tracking-[0.4em]`} aria-label="Code from your email" />
                  </>
                )}
              </>
            ) : (
              <>
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="WhatsApp number, e.g. +91 98470 12345" className={input} aria-label="Your WhatsApp number" autoComplete="tel" />
                <p className="text-xs text-zinc-500">Your number is recorded with your answer. It is not checked, so the team may confirm with you on WhatsApp.</p>
              </>
            )}
          </div>

          {error && <p className="text-sm text-rose-600">{error}</p>}
          <button type="button" onClick={submit} disabled={busy !== null} className="h-12 w-full rounded-xl bg-zinc-900 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-white dark:text-zinc-900">
            {busy === 'send' ? 'Sending…' : 'Send my answer'}
          </button>
        </>
      )}
      {!decision && error && <p className="text-sm text-rose-600">{error}</p>}
      <p className="text-center text-[11px] text-zinc-400">Your name, email or number, the time, and your device are recorded with your answer. This link works once and expires on {new Date(props.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.</p>
    </div>
  );
}
