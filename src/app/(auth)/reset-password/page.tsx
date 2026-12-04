'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, Lock, Eye, EyeOff, CheckCircle2, AlertTriangle } from 'lucide-react';
import { checkPasswordStrength } from '@/lib/passwordUtils';
import { PasswordStrengthMeter } from '@/components/shared/PasswordStrengthMeter';

function ResetForm() {
  const token = useSearchParams()?.get('token') ?? '';
  const [state, setState] = useState<'checking' | 'valid' | 'invalid' | 'done'>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) { setState('invalid'); return; }
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`)
      .then((r) => r.json() as Promise<{ data?: { valid?: boolean } }>)
      .then((j) => setState(j.data?.valid ? 'valid' : 'invalid'))
      .catch(() => setState('invalid'));
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 10) { setError('Use at least 10 characters.'); return; }
    if (checkPasswordStrength(password).score < 2) { setError('Password is too weak. Add uppercase letters, numbers or symbols.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) });
      const json = await res.json().catch(() => ({})) as { error?: string };
      if (res.ok) setState('done');
      else setError(json.error ?? 'Could not change the password. Please try again.');
    } catch {
      setError('Could not reach the portal. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const card = 'rounded-2xl border border-gray-100 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(142,81,255,0.18)]';

  if (state === 'checking') return <div className={`${card} flex justify-center`}><Loader2 className="h-6 w-6 animate-spin text-brand" /></div>;

  if (state === 'invalid') {
    return (
      <div className={`${card} space-y-4 text-center`}>
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
        <h2 className="text-xl font-semibold text-gray-900">This link cannot be used</h2>
        <p className="text-sm text-gray-500">It has expired or was already used. Ask for a new one.</p>
        <Link href="/forgot-password" className="inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">Get a new link</Link>
      </div>
    );
  }

  if (state === 'done') {
    return (
      <div className={`${card} space-y-4 text-center`}>
        <CheckCircle2 className="mx-auto h-10 w-10 text-green-500" />
        <h2 className="text-xl font-semibold text-gray-900">Password changed</h2>
        <p className="text-sm text-gray-500">You can sign in with your new password now.</p>
        <Link href="/login" className="inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">Go to sign in</Link>
      </div>
    );
  }

  return (
    <div className={card}>
      <div className="mb-6 text-center">
        <h2 className="text-2xl font-semibold text-gray-900">Choose a new password</h2>
        <p className="mt-1 text-sm text-gray-400">At least 10 characters, with uppercase letters, numbers or symbols.</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="pw" className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1.5">New password</label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none"><Lock className="w-4 h-4 text-gray-400" /></div>
            <input
              id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full pl-10 pr-11 h-10 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand focus:outline-none focus:border-brand"
            />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600" aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {password && <div className="mt-2"><PasswordStrengthMeter password={password} /></div>}
        </div>
        <div>
          <label htmlFor="pw2" className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1.5">Confirm password</label>
          <input
            id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
            className="w-full px-3 h-10 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-brand focus:outline-none focus:border-brand"
          />
        </div>
        {error && <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3"><p className="text-xs text-status-absent font-medium">{error}</p></div>}
        <button
          type="submit" disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-brand text-white h-10 px-4 rounded-lg text-sm font-medium hover:bg-brand-hover transition-colors duration-150 active:scale-[0.98] shadow-sm disabled:opacity-60"
        >
          {busy ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : 'Change password'}
        </button>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={null}><ResetForm /></Suspense>;
}
