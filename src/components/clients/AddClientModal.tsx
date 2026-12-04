'use client';

import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCreateClient } from '@/hooks/useClients';
import { useEmployeeList } from '@/hooks/useTasks';

const schema = z.object({
  name:         z.string().min(1, 'Name is required').max(150),
  industry:     z.string().max(100).optional(),
  website:      z.string().max(300).optional(),
  contactName:  z.string().max(150).optional(),
  contactEmail: z.string().email('Enter a valid email').max(200).optional().or(z.literal('')),
  contactPhone: z.string().max(30).optional(),
  accountLeadId: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

interface AddClientModalProps {
  onClose: () => void;
}

export function AddClientModal({ onClose }: AddClientModalProps) {
  const router = useRouter();
  const createClient = useCreateClient();
  const { data: employees = [] } = useEmployeeList();

  const { register, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', industry: '', website: '', contactName: '', contactEmail: '', contactPhone: '', accountLeadId: '' },
  });

  const fieldClass = (hasError: boolean) => cn(
    'w-full px-3 py-2.5 text-sm bg-gray-50 dark:bg-surface-dark-2 border rounded-lg focus:ring-2 focus:ring-brand focus:outline-none transition-colors duration-150 text-gray-900 dark:text-white',
    hasError ? 'border-status-absent focus:ring-status-absent/30' : 'border-gray-200 dark:border-violet-900/40',
  );

  function onSubmit(data: FormValues) {
    createClient.mutate(
      { ...data, accountLeadId: data.accountLeadId || undefined },
      { onSuccess: (client) => { onClose(); router.push(`/clients/${client.id}`); } },
    );
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/30 dark:bg-black/50 z-40" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-surface-dark-2 rounded-2xl border border-gray-200 dark:border-violet-900/40 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-violet-900/30 shrink-0">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">New Client</h2>
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150 active:scale-[0.98]">
              <X className="w-4 h-4 text-gray-500 dark:text-violet-300/55" />
            </button>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">
                Client Name <span className="text-status-absent">*</span>
              </label>
              <input {...register('name')} placeholder="e.g. Acme Corp" autoFocus className={fieldClass(!!errors.name)} />
              {errors.name && <p className="text-xs text-status-absent mt-1">{errors.name.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Industry</label>
                <input {...register('industry')} placeholder="e.g. E-commerce" className={fieldClass(false)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Website</label>
                <input {...register('website')} placeholder="e.g. acme.com" className={fieldClass(false)} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Contact Person</label>
                <input {...register('contactName')} placeholder="e.g. Jane Doe" className={fieldClass(false)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Contact Email</label>
                <input {...register('contactEmail')} placeholder="jane@acme.com" className={fieldClass(!!errors.contactEmail)} />
                {errors.contactEmail && <p className="text-xs text-status-absent mt-1">{errors.contactEmail.message}</p>}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Contact Phone</label>
                <input {...register('contactPhone')} placeholder="+91…" className={fieldClass(false)} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1.5">Account Lead</label>
                <select {...register('accountLeadId')} className={fieldClass(false)}>
                  <option value="">Unassigned</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
            </div>

            <p className="text-xs text-gray-400 dark:text-violet-300/45">
              You can add a logo and more details once the client is created.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-violet-200/70 bg-white dark:bg-surface-dark-3 border border-gray-200 dark:border-violet-900/40 rounded-lg hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150 active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createClient.isPending}
                className="flex items-center gap-2 px-5 py-2 text-sm font-medium bg-brand hover:bg-brand-hover text-white rounded-lg transition-colors duration-150 active:scale-[0.98] disabled:opacity-60 shadow-sm"
              >
                {createClient.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                Create Client
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
