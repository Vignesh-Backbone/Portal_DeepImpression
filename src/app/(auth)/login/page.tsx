'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

// ── Schema ────────────────────────────────────────────────────────────────────
const loginSchema = z.object({
  email:    z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

// ── Page ──────────────────────────────────────────────────────────────────────
function LoginForm() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams?.get('callbackUrl') ?? null;
  const [showPassword, setShowPassword] = useState(false);
  const [serverError,  setServerError]  = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (data: LoginFormValues) => {
    setServerError('');
    const result = await signIn('credentials', {
      email:    data.email,
      password: data.password,
      redirect: false,
    });

    if (result?.error) {
      // One message for every kind of failure, so the form cannot be used to find out who has an account.
      setServerError('Sign-in failed. Check your email and password. After several wrong attempts sign-in is paused for 15 minutes. If you still cannot get in, contact your administrator.');
    } else {
      // Check if user must change password
      const session = await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()) as { user?: { mustChangePassword?: boolean } };
      // Honor a callbackUrl (e.g. set by middleware redirecting from /oauth/authorize)
      // so third-party MCP/OAuth connections return to the right place after login.
      const target = session?.user?.mustChangePassword
        ? '/change-password'
        : (callbackUrl && callbackUrl !== '/' && callbackUrl.startsWith('/') && !callbackUrl.startsWith('//') ? callbackUrl : '/');   // '/' sends each person to their own home page
      if (target !== '/change-password') toast.success('Signed in successfully!');
      // A full page load, not router.push + router.refresh: those two raced (the refresh re-rendered /login and
      // cancelled the push), so people had to sign in twice. A fresh load also sends the new session cookie everywhere.
      window.location.assign(target);
    }
  };

  const isBusy = isSubmitting;

  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-8 shadow-[0_8px_40px_-12px_rgba(43,36,109,0.18)]">
      {/* Heading */}
      <div className="mb-8 text-center">
        <h2 className="text-2xl font-semibold text-gray-900">Welcome back!</h2>
        <p className="mt-1 text-sm text-gray-400">Sign in to your employee workspace</p>
      </div>

      {/* Credentials form */}
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {/* Email */}
        <div>
          <label htmlFor="email" className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1.5">
            Email address
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
              <Mail className="w-4 h-4 text-gray-400" />
            </div>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              {...register('email')}
              className={cn(
                'w-full pl-10 pr-4 h-10 text-sm bg-gray-50 border rounded-lg focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 placeholder:text-gray-400',
                errors.email
                  ? 'border-status-absent focus:ring-status-absent/30'
                  : 'border-gray-200 focus:border-brand',
              )}
            />
          </div>
          {errors.email && (
            <p className="text-xs text-status-absent mt-1">{errors.email.message}</p>
          )}
        </div>

        {/* Password */}
        <div>
          <label htmlFor="password" className="block text-xs font-medium text-gray-500 uppercase tracking-wider mb-1.5">
            Password
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
              <Lock className="w-4 h-4 text-gray-400" />
            </div>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              {...register('password')}
              className={cn(
                'w-full pl-10 pr-11 h-10 text-sm bg-gray-50 border rounded-lg focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 placeholder:text-gray-400',
                errors.password
                  ? 'border-status-absent focus:ring-status-absent/30'
                  : 'border-gray-200 focus:border-brand',
              )}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 transition-colors duration-150"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs text-status-absent mt-1">{errors.password.message}</p>
          )}
          <div className="mt-2 text-right">
            <Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">Forgot password?</Link>
          </div>
        </div>

        {/* Server error */}
        {serverError && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3">
            <p className="text-xs text-status-absent font-medium">{serverError}</p>
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={isBusy}
          className="w-full mt-2 flex items-center justify-center gap-2 bg-brand text-white h-10 px-4 rounded-lg text-sm font-medium hover:bg-brand-hover transition-colors duration-150 active:scale-[0.98] shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
      </form>

      {/* Footer note */}
      <p className="text-center text-xs text-gray-400 mt-8">
        Access is restricted to authorised employees only.
        <br />
        Contact your IT administrator if you need help.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
