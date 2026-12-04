'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Eye, EyeOff } from 'lucide-react';
import { PasswordStrengthMeter } from '@/components/shared/PasswordStrengthMeter';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useEmployee } from '@/hooks/useEmployees';
import { cn } from '@/lib/utils';
import { IC } from './shared';

const securitySchema = z.object({
  currentPassword: z.string().min(1, 'Required'),
  newPassword:     z.string().min(10, 'Min 10 characters'),
  confirmPassword: z.string(),
}).refine((d) => d.newPassword === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

type SecurityInput = z.infer<typeof securitySchema>;

// ── Security tab ──────────────────────────────────────────────────────────────

export function SecurityTab() {
  const { user } = useAuth();
  const { data: employee } = useEmployee(user?.id ?? null);
  const [saving,      setSaving]      = useState(false);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew,     setShowNew]     = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<SecurityInput>({
    resolver: zodResolver(securitySchema),
  });

  const newPwd = watch('newPassword') ?? '';

  async function onSubmit(data: SecurityInput) {
    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: data.currentPassword, newPassword: data.newPassword }),
      });
      if (!res.ok) { const e = await res.json() as { error: string }; throw new Error(e.error); }
      toast.success('Password changed successfully.');
      reset();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setSaving(false);
    }
  }

  const pwdIC = (hasErr: boolean) => cn(IC, 'pr-11', hasErr ? 'border-status-absent' : '');

  const lastChanged = (employee as (typeof employee & { passwordChangedAt?: string | null }) | null)?.passwordChangedAt;
  const setBy       = (employee as (typeof employee & { passwordSetBy?: string | null }) | null)?.passwordSetBy;

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Change Password</h2>
        <p className="text-xs text-gray-400 dark:text-violet-300/45 mb-5">Only applies if you signed in with email and password.</p>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 max-w-sm">
          {/* Current password */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Current Password</label>
            <div className="relative">
              <input type={showCurrent ? 'text' : 'password'} {...register('currentPassword')} className={pwdIC(!!errors.currentPassword)} />
              <button type="button" onClick={() => setShowCurrent((v) => !v)} className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 transition-colors duration-150">
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.currentPassword && <p className="text-xs text-status-absent mt-1">{errors.currentPassword.message}</p>}
          </div>

          {/* New password */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">New Password</label>
            <div className="relative">
              <input type={showNew ? 'text' : 'password'} {...register('newPassword')} className={pwdIC(!!errors.newPassword)} placeholder="Min 10 characters" />
              <button type="button" onClick={() => setShowNew((v) => !v)} className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 transition-colors duration-150">
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <PasswordStrengthMeter password={newPwd} />
            {errors.newPassword && <p className="text-xs text-status-absent mt-1">{errors.newPassword.message}</p>}
          </div>

          {/* Confirm password */}
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Confirm New Password</label>
            <div className="relative">
              <input type={showConfirm ? 'text' : 'password'} {...register('confirmPassword')} className={pwdIC(!!errors.confirmPassword)} placeholder="Re-enter password" />
              <button type="button" onClick={() => setShowConfirm((v) => !v)} className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-600 transition-colors duration-150">
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.confirmPassword && <p className="text-xs text-status-absent mt-1">{errors.confirmPassword.message}</p>}
          </div>

          <button type="submit" disabled={saving} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Update Password
          </button>
        </form>

        {(lastChanged ?? setBy) && (
          <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-4">
            {lastChanged && <>Last changed: {new Date(lastChanged).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</>}
            {lastChanged && setBy && ' · '}
            {setBy && <>Set by: {setBy === 'ADMIN' ? 'Admin' : 'You'}</>}
          </p>
        )}
      </div>

      <div className="border-t border-gray-100 dark:border-violet-900/40 pt-6">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Two-Factor Authentication</h2>
        <p className="text-xs text-gray-400 dark:text-violet-300/45">Two-factor authentication coming soon.</p>
      </div>
    </div>
  );
}
