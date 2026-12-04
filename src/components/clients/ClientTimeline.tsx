'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { CheckCircle2, FileText, FolderKanban, KeyRound, Loader2, MessageSquare, Phone, PlusCircle, Send, StickyNote, Trash2, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAddNote, useClientTimeline, useDeleteNote } from '@/hooks/useClientProfile';
import { NOTE_KINDS, NOTE_LABEL, monthOf, type NoteKind, type TimelineEvent, type TimelineGroup } from '@/lib/clientRules';

export const FIELD = 'w-full px-3 py-2 text-sm bg-white dark:bg-surface-dark-2 border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-900 dark:text-white placeholder:text-gray-400 focus:ring-2 focus:ring-brand focus:outline-none dark:[color-scheme:dark]';

const LOOK: Record<TimelineGroup, { icon: React.ElementType; tone: string; label: string }> = {
  WORK:     { icon: CheckCircle2,  tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', label: 'Work' },
  APPROVAL: { icon: Send,          tone: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',             label: 'Approvals' },
  REPORT:   { icon: FileText,      tone: 'bg-violet-500/10 text-violet-600 dark:text-violet-300',    label: 'Reports' },
  PROJECT:  { icon: FolderKanban,  tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',       label: 'Projects' },
  LOGIN:    { icon: KeyRound,      tone: 'bg-gray-500/10 text-gray-600 dark:text-gray-300',          label: 'Logins' },
  CONTACT:  { icon: Phone,         tone: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',          label: 'Calls & meetings' },
  NOTE:     { icon: StickyNote,    tone: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400',    label: 'Notes' },
  FILE:     { icon: FileText,      tone: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',          label: 'Files' },
};
const FILTERS: TimelineGroup[] = ['WORK', 'APPROVAL', 'CONTACT', 'NOTE', 'REPORT', 'PROJECT', 'LOGIN'];

function Composer({ clientId }: { clientId: string }) {
  const add = useAddNote(clientId);
  const [kind, setKind] = useState<NoteKind>('CALL');
  const [body, setBody] = useState('');
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (body.trim().length >= 2) add.mutate({ kind, body, occurredAt: day }, { onSuccess: () => { setBody(''); setDay(today); } }); }}
      className="rounded-xl border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <PlusCircle className="w-4 h-4 text-brand" />
        <p className="text-sm font-medium text-gray-900 dark:text-white">Write it down</p>
        <div className="ml-auto flex flex-wrap gap-1" role="radiogroup" aria-label="What happened">
          {NOTE_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cn('h-7 px-2.5 rounded-full text-xs font-medium border transition-colors', kind === k ? 'bg-brand text-white border-brand' : 'border-gray-200 dark:border-violet-900/40 text-gray-600 dark:text-violet-200/80 hover:bg-gray-50 dark:hover:bg-white/5')}>
              {NOTE_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={2000} className={cn(FIELD, 'resize-none')}
        placeholder={kind === 'NOTE' ? 'e.g. Prefers creatives in the evening. Do not use red.' : 'e.g. Priya wants a Diwali push, budget 40k. Send plan by Friday.'} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-violet-300/60">
          On <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} className={cn(FIELD, 'w-auto py-1')} />
          {kind !== 'NOTE' && <span>· counts as speaking to the client</span>}
        </label>
        <button type="submit" disabled={add.isPending || body.trim().length < 2} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-50">
          {add.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Add
        </button>
      </div>
    </form>
  );
}

function Item({ e, clientId, canDelete, onDelete }: { e: TimelineEvent; clientId: string; canDelete: boolean; onDelete: (id: string) => void }) {
  const look = LOOK[e.group];
  const Icon = look.icon;
  const title = <span className="text-sm font-medium text-gray-900 dark:text-white">{e.title}</span>;
  const noteId = e.id.startsWith('n') ? e.id.slice(1) : null;
  return (
    <li className="flex gap-3 py-3">
      <span className={cn('mt-0.5 size-8 shrink-0 rounded-full grid place-items-center', look.tone)}><Icon className="w-4 h-4" /></span>
      <div className="min-w-0 flex-1">
        {e.href ? <Link href={e.href} className="hover:text-brand hover:underline">{title}</Link> : title}
        {e.detail && <p className="text-sm text-gray-700 dark:text-violet-100/80 whitespace-pre-wrap mt-0.5">{e.detail}</p>}
        <p className="text-xs text-gray-500 dark:text-violet-300/60 mt-0.5">
          {format(parseISO(e.at), 'd MMM yyyy, h:mm a')}{e.actor ? ` · ${e.actor}` : ''}
        </p>
      </div>
      {noteId && canDelete && (
        <button type="button" onClick={() => { if (window.confirm('Remove this note from the timeline?')) onDelete(noteId); }} className="self-start p-1.5 text-gray-400 hover:text-status-absent" aria-label="Remove note" data-client={clientId}>
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </li>
  );
}

/** Everything done for this client in one list, plus a box to write down calls and notes. */
export function ClientTimeline({ clientId }: { clientId: string }) {
  const { data, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useClientTimeline(clientId);
  const del = useDeleteNote(clientId);
  const [only, setOnly] = useState<TimelineGroup | ''>('');

  const events = useMemo(() => (data?.pages.flatMap((p) => p.events) ?? []).filter((e) => !only || e.group === only), [data, only]);
  const months = useMemo(() => {
    const m = new Map<string, TimelineEvent[]>();
    for (const e of events) m.set(monthOf(e.at), [...(m.get(monthOf(e.at)) ?? []), e]);
    return [...m.entries()];
  }, [events]);

  return (
    <div className="space-y-5">
      <Composer clientId={clientId} />

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter the timeline">
        {([['', 'Everything'], ...FILTERS.map((g) => [g, LOOK[g].label])] as [string, string][]).map(([id, label]) => (
          <button key={id || 'all'} type="button" aria-pressed={only === id} onClick={() => setOnly(id as TimelineGroup | '')}
            className={cn('h-8 px-3 rounded-full text-[13px] font-medium border transition-colors', only === id ? 'bg-brand text-white border-brand' : 'border-gray-200 dark:border-violet-900/40 text-gray-700 dark:text-violet-100/85 hover:bg-gray-50 dark:hover:bg-white/5')}>
            {label}
          </button>
        ))}
      </div>

      {isError ? (
        <p className="text-sm text-gray-500">Could not load the timeline. <button type="button" className="text-brand underline" onClick={() => void refetch()}>Try again</button></p>
      ) : isLoading ? (
        <div className="h-40 rounded-xl bg-gray-100 dark:bg-surface-dark-3 animate-pulse" />
      ) : events.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 dark:border-violet-900/40 p-10 text-center text-sm text-gray-500 dark:text-violet-300/60">
          <Users className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-violet-400/35" />
          {only ? 'Nothing of that kind yet.' : 'Nothing yet. Work on this client\'s tasks, and the calls and notes you write above, will show up here.'}
        </div>
      ) : (
        <div className="space-y-5">
          {months.map(([m, list]) => (
            <section key={m}>
              <h3 className="text-sm font-semibold text-gray-800 dark:text-violet-100 mb-1 sticky top-0 bg-[var(--background,transparent)] py-1">{format(parseISO(`${m}-01`), 'MMMM yyyy')}</h3>
              <ul className="rounded-xl border border-gray-200 dark:border-violet-900/40 bg-white dark:bg-surface-dark-3 divide-y divide-gray-100 dark:divide-violet-900/25 px-4">
                {list.map((e) => <Item key={e.id} e={e} clientId={clientId} canDelete onDelete={(id) => del.mutate(id)} />)}
              </ul>
            </section>
          ))}
          {hasNextPage && (
            <div className="text-center">
              <button type="button" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()} className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-gray-200 dark:border-violet-900/40 rounded-lg text-gray-700 dark:text-violet-100 hover:bg-gray-50 dark:hover:bg-white/5">
                {isFetchingNextPage ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquare className="w-4 h-4" />} Show older
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
