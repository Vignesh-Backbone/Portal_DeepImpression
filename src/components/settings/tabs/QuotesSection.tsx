'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X, Quote as QuoteIcon, Plus, Pencil, Trash2, Lock } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { errBody } from '@/lib/errBody';
import { IC, Toggle } from './shared';

// ── Motivational Quotes section (inside CompanyTab) ─────────────────────────

interface AdminQuote {
  id:        string;
  text:      string;
  author:    string | null;
  isSystem:  boolean;
  isActive:  boolean;
  addedBy:   { id: string; name: string; avatarUrl: string | null } | null;
  createdAt: string;
}

const quoteFormSchema = z.object({
  text:   z.string().min(10, 'At least 10 characters.').max(300, 'Max 300 characters.'),
  author: z.string().max(100).optional(),
});
type QuoteFormInput = z.infer<typeof quoteFormSchema>;

function QuoteFormModal({
  open, onClose, initial,
}: {
  open:     boolean;
  onClose:  () => void;
  initial?: AdminQuote;
}) {
  const qc = useQueryClient();
  const isEdit = !!initial;

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<QuoteFormInput>({
    resolver: zodResolver(quoteFormSchema),
    values: { text: initial?.text ?? '', author: initial?.author ?? '' },
  });

  const textLen = watch('text')?.length ?? 0;

  const save = useMutation({
    mutationFn: async (data: QuoteFormInput) => {
      const url    = isEdit ? `/api/admin/quotes/${initial!.id}` : '/api/admin/quotes';
      const method = isEdit ? 'PATCH' : 'POST';
      const res    = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: data.text, author: data.author || null }),
      });
      if (!res.ok) {
        const err = await errBody(res);
        throw new Error(typeof err.error === 'string' ? err.error : 'Failed to save quote');
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-quotes'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
      toast.success(isEdit ? 'Quote updated.' : 'Quote added.');
      reset();
      onClose();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to save quote'),
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white dark:bg-surface-dark-2 border border-gray-200 dark:border-violet-900/40 rounded-2xl shadow-xl p-6 w-full max-w-md mx-4">
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
            {isEdit ? 'Edit Quote' : 'Add Quote'}
          </h3>
          <button onClick={onClose} className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150">
            <X className="w-4 h-4 text-gray-400" />
          </button>
        </div>
        <form onSubmit={handleSubmit((d) => save.mutate(d))} className="space-y-4">
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">
              Quote Text <span className="normal-case text-gray-400">({textLen}/300)</span>
            </label>
            <textarea
              {...register('text')}
              rows={4}
              placeholder="Enter an inspiring quote..."
              className={`${IC} resize-none`}
            />
            {errors.text && <p className="text-xs text-status-absent mt-1">{errors.text.message}</p>}
          </div>
          <div>
            <label className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1 block">
              Author <span className="normal-case text-gray-400">(optional)</span>
            </label>
            <input
              {...register('author')}
              placeholder="e.g. Steve Jobs"
              className={IC}
            />
          </div>
          <div className="flex justify-end gap-3 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-violet-200/70 border border-gray-200 dark:border-violet-900/40 rounded-lg hover:bg-gray-50 dark:hover:bg-surface-dark-3 transition-colors duration-150">
              Cancel
            </button>
            <button type="submit" disabled={save.isPending} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
              {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEdit ? 'Save Changes' : 'Add Quote'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function QuotesSection() {
  const qc = useQueryClient();
  const [modalOpen,    setModalOpen]    = useState(false);
  const [editTarget,   setEditTarget]   = useState<AdminQuote | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<AdminQuote | null>(null);

  const { data: quotes, isLoading } = useQuery({
    queryKey: ['admin-quotes'],
    queryFn: async () => {
      const res = await fetch('/api/admin/quotes');
      if (!res.ok) throw new Error('Failed to fetch quotes');
      const json = await res.json() as { data: AdminQuote[] };
      return json.data;
    },
    staleTime: 1000 * 60 * 5,
  });

  const toggleActive = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const res = await fetch(`/api/admin/quotes/${id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error('Failed to update quote');
    },
    onMutate: async ({ id, isActive }) => {
      await qc.cancelQueries({ queryKey: ['admin-quotes'] });
      const prev = qc.getQueryData<AdminQuote[]>(['admin-quotes']);
      qc.setQueryData<AdminQuote[]>(['admin-quotes'], (old) =>
        old?.map((q) => q.id === id ? { ...q, isActive } : q) ?? []
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['admin-quotes'], ctx.prev);
      toast.error('Failed to update quote.');
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['admin-quotes'] });
      qc.invalidateQueries({ queryKey: ['quotes'] });
    },
  });

  const deleteQuote = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/quotes/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete quote');
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ['admin-quotes'] });
      const prev = qc.getQueryData<AdminQuote[]>(['admin-quotes']);
      qc.setQueryData<AdminQuote[]>(['admin-quotes'], (old) =>
        old?.filter((q) => q.id !== id) ?? []
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['admin-quotes'], ctx.prev);
      toast.error('Failed to delete quote.');
    },
    onSuccess: () => {
      toast.success('Quote deleted.');
      qc.invalidateQueries({ queryKey: ['quotes'] });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin-quotes'] }),
  });

  const systemQuotes = quotes?.filter((q) => q.isSystem)  ?? [];
  const customQuotes = quotes?.filter((q) => !q.isSystem) ?? [];
  const totalActive  = quotes?.filter((q) => q.isActive).length ?? 0;

  function QuoteRow({ quote }: { quote: AdminQuote }) {
    return (
      <div className="flex items-start gap-3 border-b border-gray-50 dark:border-violet-900/50 last:border-0 py-3 px-2 rounded-lg hover:bg-gray-50/50 dark:hover:bg-surface-dark-3/20 transition-colors duration-150">
        {/* Active toggle */}
        <div className="pt-0.5 shrink-0">
          <Toggle
            checked={quote.isActive}
            onChange={(v) => toggleActive.mutate({ id: quote.id, isActive: v })}
          />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <p className={cn(
            'text-sm leading-snug line-clamp-2',
            quote.isActive
              ? 'text-gray-800 dark:text-violet-100/80 italic'
              : 'text-gray-400 dark:text-violet-300/45 line-through',
          )}>
            {quote.text}
          </p>
          {quote.author && (
            <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5 not-italic">— {quote.author}</p>
          )}
          {/* Tag pills */}
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {quote.isSystem && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 dark:bg-surface-dark-3 text-gray-500 dark:text-violet-300/55">
                <Lock className="w-2.5 h-2.5" /> System
              </span>
            )}
            {!quote.isActive && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400">
                Inactive
              </span>
            )}
            {!quote.isSystem && quote.addedBy && (
              <span className="text-[10px] text-gray-400 dark:text-violet-300/45">
                Added by {quote.addedBy.name}
              </span>
            )}
          </div>
        </div>

        {/* Actions — custom quotes only */}
        {!quote.isSystem && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => { setEditTarget(quote); setModalOpen(true); }}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-violet-200/70 hover:bg-gray-100 dark:hover:bg-surface-dark-3 transition-colors duration-150"
              title="Edit quote"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setDeleteTarget(quote)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors duration-150"
              title="Delete quote"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="border-t border-gray-100 dark:border-violet-900/40 pt-6">
      {/* Section header */}
      <div className="flex items-start justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Motivational Quotes</h2>
          <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">Quotes shown to all employees on their dashboard.</p>
        </div>
        <button
          onClick={() => { setEditTarget(undefined); setModalOpen(true); }}
          className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium bg-brand text-white rounded-lg hover:bg-brand-hover transition-colors duration-150 active:scale-[0.98] shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> Add Quote
        </button>
      </div>

      {/* Stats strip */}
      {quotes && (
        <p className="text-xs text-gray-400 dark:text-violet-300/45 mb-4">
          {quotes.length} total
          <span className="mx-1.5">·</span>
          {totalActive} active
          <span className="mx-1.5">·</span>
          {systemQuotes.length} system defaults
        </p>
      )}

      {/* Loading skeleton */}
      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-start gap-3 py-3 px-2">
              <div className="w-9 h-5 bg-gray-200 dark:bg-surface-dark-3 rounded-full animate-pulse shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <div className="h-3 bg-gray-200 dark:bg-surface-dark-3 rounded animate-pulse w-full" />
                <div className="h-3 bg-gray-200 dark:bg-surface-dark-3 rounded animate-pulse w-2/3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Quote list */}
      {!isLoading && quotes && (
        <div>
          {/* Custom quotes */}
          {customQuotes.length > 0 && (
            <div className="mb-2">
              <p className="text-[10px] font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1 px-2">
                Custom Quotes ({customQuotes.length})
              </p>
              {customQuotes.map((q) => <QuoteRow key={q.id} quote={q} />)}
            </div>
          )}

          {/* Empty state — no custom quotes */}
          {customQuotes.length === 0 && (
            <div className="flex flex-col items-center py-6 text-center">
              <QuoteIcon className="w-8 h-8 text-gray-200 dark:text-violet-400/35 mb-2" />
              <p className="text-sm font-medium text-gray-500 dark:text-violet-300/55">No custom quotes yet.</p>
              <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">Add your own inspiring quotes to motivate your team.</p>
              <button
                onClick={() => { setEditTarget(undefined); setModalOpen(true); }}
                className="mt-3 text-xs font-medium text-brand hover:underline"
              >
                + Add your first quote
              </button>
            </div>
          )}

          {/* System quotes */}
          {systemQuotes.length > 0 && (
            <div className="mt-2">
              <p className="text-[10px] font-medium text-gray-400 dark:text-violet-300/45 uppercase tracking-wider mb-1 px-2">
                System Defaults ({systemQuotes.length})
              </p>
              {systemQuotes.map((q) => <QuoteRow key={q.id} quote={q} />)}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit modal */}
      <QuoteFormModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setEditTarget(undefined); }}
        initial={editTarget}
      />

      {/* Delete confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete this quote?"
        description={deleteTarget ? `"${deleteTarget.text.slice(0, 60)}${deleteTarget.text.length > 60 ? '…' : ''}"` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteQuote.mutate(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
