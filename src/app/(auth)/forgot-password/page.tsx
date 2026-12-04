'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2, Mail, ArrowLeft, CheckCircle2 } from 'lucide-react';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      if (res.ok) setSent(true);
      else setError('Enter a valid email address.');
    } catch {
      setError('Could not reach the portal. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(142,81,255,0.18)]">
      <div className="mb-6 text-center">
        <h2 className="text-2xl font-semibold text-gray-900">Forgot your password?</h2>
        <p className="mt-1 text-sm text-gray-400">Enter your work email and we will send you a link to choose a new one.</p>
      </div>

      {sent ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-green-500" />
          <p className="text-sm text-gray-600">
            If that email belongs to an active account, a reset link is on its way. It works once and expires in 30 minutes.
            Check your spam folder too.
          </p>
          <p className="text-xs text-gray-400">Nothing arrived after a few minutes? Ask an administrator to reset it for you.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1.5">Email address</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none"><Mail className="w-4 h-4 text-gray-400" /></div>
              <input
                id="email" type="email" autoComplete="email" placeholder="you@company.com" value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-10 pr-4 h-10 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand focus:outline-none focus:border-brand placeholder:text-gray-400"
              />
            </div>
          </div>
          {error && <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3"><p className="text-xs text-status-absent font-medium">{error}</p></div>}
          <button
            type="submit" disabled={busy || !email}
            className="w-full flex items-center justify-center gap-2 bg-brand text-white h-10 px-4 rounded-lg text-sm font-medium hover:bg-brand-hover transition-colors duration-150 active:scale-[0.98] shadow-sm disabled:opacity-60"
          >
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Sending…</> : 'Send reset link'}
          </button>
        </form>
      )}

      <div className="mt-6 text-center">
        <Link href="/login" className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-700"><ArrowLeft className="w-3 h-3" /> Back to sign in</Link>
      </div>
    </div>
  );
}
