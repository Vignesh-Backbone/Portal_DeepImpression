'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { AvatarUpload } from '@/components/shared/AvatarUpload';
import { useAuth } from '@/hooks/useAuth';
import { useEmployee, useUpdateEmployee } from '@/hooks/useEmployees';
import { SkeletonCard } from '@/components/shared/SkeletonCard';
import { updateOwnProfileSchema, type UpdateOwnProfileInput } from '@/lib/validations/employee';
import { IC } from './shared';

// ── Profile tab ───────────────────────────────────────────────────────────────

export function ProfileTab() {
  const { user } = useAuth();
  const { data: employee, isLoading } = useEmployee(user?.id ?? null);
  const update = useUpdateEmployee(user?.id ?? '');
  const queryClient = useQueryClient();
  const [avatarUrl, setAvatarUrl] = useState<string | null | undefined>(undefined);

  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<UpdateOwnProfileInput>({
    resolver: zodResolver(updateOwnProfileSchema),
    values: { name: employee?.name ?? '', phone: employee?.phone ?? '', avatarUrl: employee?.avatarUrl ?? '' },
  });

  if (isLoading || !employee) return <SkeletonCard className="h-64" />;

  const displayAvatarUrl = avatarUrl !== undefined ? avatarUrl : employee.avatarUrl;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Profile Information</h2>
        {/* Avatar */}
        <div className="flex items-center gap-6 mb-6 pb-6 border-b border-gray-100 dark:border-violet-900/40">
          <AvatarUpload
            currentAvatarUrl={displayAvatarUrl ?? null}
            userName={employee.name}
            size="lg"
            onUploadComplete={(url) => {
              setAvatarUrl(url);
              queryClient.invalidateQueries({ queryKey: ['employees', user?.id] });
            }}
          />
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">{employee.name}</p>
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">{employee.designation ?? employee.department ?? ''}</p>
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-2">JPG, PNG or WebP · Max 10 MB</p>
          </div>
        </div>
        {/* Form */}
        <form onSubmit={handleSubmit((d) => update.mutate(d))} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Full Name</label>
              <input {...register('name')} className={IC} />
              {errors.name && <p className="text-xs text-status-absent mt-1">{errors.name.message}</p>}
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Work Email</label>
              <input value={employee.email} disabled className={`${IC} opacity-50 cursor-not-allowed`} />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Phone</label>
              <input {...register('phone')} className={IC} placeholder="+91 98765 43210" />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">Designation</label>
              <input value={employee.designation ?? ''} disabled className={`${IC} opacity-50 cursor-not-allowed`} />
            </div>
          </div>
          <button type="submit" disabled={update.isPending || !isDirty} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
            {update.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Changes
          </button>
        </form>
      </div>
    </div>
  );
}
