'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Check, EyeOff, Lightbulb, Lock, PenLine, Plus, Send, Trash2, Users, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { Card } from '@/components/ui/Card';
import { FestiveBanner } from '@/components/fun/FestiveBanner';
import { celebrateAt } from '@/lib/fun/client';
import {
  MAX_RESOLUTIONS, RESOLUTION_IDEAS, RESOLUTION_MAX, SUGGESTION_AREAS, SUGGESTION_MAX, type Resolution,
} from '@/lib/fun/festive';
import { useNewYear, useRemoveSuggestion, useSaveResolutions, useSendSuggestion, type NewYear } from '@/hooks/useNewYear';

const input = 'w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-brand/50 dark:border-white/10 dark:bg-surface-dark dark:text-white';

function Head({ icon: Icon, title, subtitle, tone }: { icon: React.ElementType; title: string; subtitle: string; tone: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-black/10 p-0.5 shadow-sm dark:border-white/10">
        <span className={cn('flex size-full items-center justify-center rounded-md bg-gradient-to-br text-white', tone)}><Icon className="size-4" /></span>
      </span>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">{title}</h2>
        <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
      </div>
    </div>
  );
}

// ── My resolutions ─────────────────────────────────────────────────────────────

function Resolutions({ data }: { data: NewYear }) {
  const save = useSaveResolutions();
  const [rows, setRows] = useState<Resolution[]>([]);
  const [dirty, setDirty] = useState(false);
  const saveBtn = useRef<HTMLButtonElement>(null);

  // Start from what is saved; do not overwrite what the person is typing when the page refetches
  useEffect(() => {
    if (dirty) return;
    setRows(data.mine.length ? data.mine : [{ text: '', shared: true, done: false }]);
  }, [data.mine, dirty]);

  const change = (i: number, patch: Partial<Resolution>) => { setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };
  const remove = (i: number) => { setRows((r) => (r.length > 1 ? r.filter((_, j) => j !== i) : [{ text: '', shared: true, done: false }])); setDirty(true); };
  const add = (text = '') => {
    setRows((r) => {
      const blank = r.findIndex((x) => !x.text.trim());
      if (text && blank >= 0) return r.map((x, j) => (j === blank ? { ...x, text } : x));
      return r.length >= MAX_RESOLUTIONS ? r : [...r, { text, shared: true, done: false }];
    });
    setDirty(true);
  };

  const filled = rows.filter((r) => r.text.trim());
  const ideas = RESOLUTION_IDEAS.filter((i) => !rows.some((r) => r.text.trim().toLowerCase() === i.toLowerCase())).slice(0, 5);
  const canAdd = rows.length < MAX_RESOLUTIONS;
  const first = data.mine.length === 0;

  const submit = () => {
    save.mutate(filled, {
      onSuccess: () => {
        setDirty(false);
        toast.success(filled.length ? `Saved. Here's to ${data.year}!` : 'Cleared.');
        if (first && filled.length) celebrateAt(saveBtn.current, { count: 120 });
      },
    });
  };

  return (
    <Card id="resolutions" className="scroll-mt-20 p-5">
      <Head icon={PenLine} title={`My ${data.year} resolutions`} subtitle={`Up to ${MAX_RESOLUTIONS}. Change them any time, and tick them off through the year.`} tone="from-emerald-500 to-teal-600" />

      <ul className="mt-4 flex flex-col gap-2.5">
        {rows.map((r, i) => (
          <li key={i} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => change(i, { done: !r.done })}
              disabled={!r.text.trim()}
              aria-pressed={r.done}
              aria-label={r.done ? 'Mark as not done' : 'Mark as done'}
              title={r.done ? 'Done' : 'Tick when you have done it'}
              className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-40', r.done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-black/20 text-transparent hover:border-emerald-500 dark:border-white/20')}
            >
              <Check className="size-3.5" />
            </button>
            <input
              value={r.text}
              onChange={(e) => change(i, { text: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && canAdd && r.text.trim()) add(); }}
              maxLength={RESOLUTION_MAX}
              placeholder={i === 0 ? `In ${data.year} I will…` : 'And…'}
              aria-label={`Resolution ${i + 1}`}
              className={cn(input, 'min-w-0 flex-1', r.done && 'text-zinc-400 line-through dark:text-zinc-500')}
            />
            <button
              type="button"
              onClick={() => change(i, { shared: !r.shared })}
              aria-pressed={r.shared}
              title={r.shared ? 'On the team wall: everyone at Backbone can see it. Click to keep it to yourself.' : 'Only you can see it. Click to put it on the team wall.'}
              className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors', r.shared ? 'border-brand/30 bg-brand/10 text-brand dark:text-violet-200' : 'border-black/10 text-zinc-500 dark:border-white/10')}
            >
              {r.shared ? <Users className="size-3.5" /> : <Lock className="size-3.5" />}
              <span className="hidden sm:inline">{r.shared ? 'Team wall' : 'Only me'}</span>
            </button>
            <button type="button" onClick={() => remove(i)} aria-label={`Remove resolution ${i + 1}`} className="shrink-0 rounded-lg p-2 text-zinc-400 hover:bg-black/5 hover:text-rose-600 dark:hover:bg-white/10"><X className="size-4" /></button>
          </li>
        ))}
      </ul>

      {canAdd && ideas.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-zinc-500">Need a start?</span>
          {ideas.map((idea) => (
            <button key={idea} type="button" onClick={() => add(idea)} className="rounded-full border border-black/10 px-2.5 py-1 text-xs text-zinc-600 transition-colors hover:border-brand/40 hover:text-brand dark:border-white/10 dark:text-zinc-300 dark:hover:text-white">{idea}</button>
          ))}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <button type="button" onClick={() => add()} disabled={!canAdd} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand disabled:text-zinc-400 dark:text-violet-200">
          <Plus className="size-3.5" /> {canAdd ? 'Add another' : `${MAX_RESOLUTIONS} is the limit`}
        </button>
        <button ref={saveBtn} type="button" onClick={submit} disabled={!dirty || save.isPending} className="rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white transition-opacity disabled:opacity-40">
          {save.isPending ? 'Saving…' : dirty || first ? 'Save' : 'Saved'}
        </button>
      </div>
    </Card>
  );
}

// ── The team wall ──────────────────────────────────────────────────────────────

function Wall({ data }: { data: NewYear }) {
  return (
    <Card className="p-5">
      <Head icon={Users} title="Team wall" subtitle={`${data.written} of ${data.teamSize} teammates have written theirs. Only what people chose to share shows here.`} tone="from-sky-500 to-indigo-600" />
      {data.wall.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-black/10 px-4 py-6 text-center text-sm text-zinc-500 dark:border-white/10">Nobody has shared a resolution yet. Yours could be the first one here.</p>
      ) : (
        <ul className="custom-scrollbar mt-4 flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1">
          {data.wall.map((p) => (
            <li key={p.userId} className="flex gap-3 rounded-xl border border-black/5 p-3 dark:border-white/10">
              <span className="size-9 shrink-0 overflow-hidden rounded-full bg-brand/10">
                {p.avatarUrl
                  ? <img src={p.avatarUrl} alt="" className="size-full object-cover" />
                  : <span className="flex size-full items-center justify-center text-sm font-semibold text-brand dark:text-violet-200">{p.name.charAt(0)}</span>}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900 dark:text-white">{p.name}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {p.items.map((it, i) => (
                    <li key={i} className={cn('flex gap-1.5 text-sm text-zinc-600 dark:text-zinc-300', it.done && 'text-zinc-400 line-through dark:text-zinc-500')}>
                      <span aria-hidden className="text-brand/60">{it.done ? '✓' : '•'}</span>{it.text}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ── What should Backbone do next year? ─────────────────────────────────────────

function Ideas({ data }: { data: NewYear }) {
  const send = useSendSuggestion();
  const remove = useRemoveSuggestion();
  const [area, setArea] = useState(0);
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);

  const submit = () => {
    send.mutate({ area, text: text.trim(), anonymous }, {
      onSuccess: () => {
        toast.success(anonymous ? 'Sent without your name. Thank you.' : 'Sent. Thank you.');
        celebrateAt(btn.current, { count: 60 });
        setText('');
      },
    });
  };

  return (
    <Card id="ideas" className="scroll-mt-20 p-5">
      <Head icon={Lightbulb} title={`What should Backbone do in ${data.year}?`} subtitle="A suggestion, an expectation, something to fix or start. Only Admins read these; your teammates cannot." tone="from-amber-500 to-orange-600" />

      {data.open ? (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="What is it about?">
            {SUGGESTION_AREAS.map((a, i) => (
              <button key={a} type="button" role="radio" aria-checked={area === i} onClick={() => setArea(i)} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium transition-colors', area === i ? 'border-brand bg-brand text-white' : 'border-black/10 text-zinc-600 hover:border-brand/40 dark:border-white/10 dark:text-zinc-300')}>{a}</button>
            ))}
          </div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={SUGGESTION_MAX}
            rows={4}
            placeholder={`What do you expect from Backbone in ${data.year}? What should we start, stop or do better?`}
            aria-label="Your suggestion"
            className={cn(input, 'mt-3 resize-y')}
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="mt-0.5 size-4 rounded border-black/20 accent-[#2B246D]" />
              <span>
                <span className="flex items-center gap-1 font-medium"><EyeOff className="size-3.5" /> Send without my name</span>
                <span className="text-zinc-500">No name is saved with it, so it cannot be traced, edited or taken back.</span>
              </span>
            </label>
            <div className="flex items-center gap-3">
              <span className="text-xs tabular-nums text-zinc-400">{text.length}/{SUGGESTION_MAX}</span>
              <button ref={btn} type="button" onClick={submit} disabled={text.trim().length < 5 || send.isPending} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-white transition-opacity disabled:opacity-40">
                <Send className="size-3.5" /> {send.isPending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-black/10 px-4 py-5 text-sm text-zinc-500 dark:border-white/10">This box is open from 20 December to 31 January each year.</p>
      )}

      {data.mySuggestions.length > 0 && (
        <div className="mt-5 border-t border-black/5 pt-4 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Sent with your name</p>
          <ul className="mt-2 flex flex-col gap-2">
            {data.mySuggestions.map((s) => (
              <li key={s.id} className="flex items-start gap-3 rounded-xl border border-black/5 p-3 dark:border-white/10">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-brand dark:text-violet-200">{s.area} · {format(new Date(s.createdAt), 'd MMM')}</p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-zinc-700 dark:text-zinc-200">{s.text}</p>
                </div>
                <button type="button" onClick={() => remove.mutate(s.id)} disabled={remove.isPending} aria-label="Take this back" title="Take this back" className="shrink-0 rounded-lg p-1.5 text-zinc-400 hover:bg-black/5 hover:text-rose-600 dark:hover:bg-white/10"><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

// ── Admin: everything the team sent ────────────────────────────────────────────

function FromTheTeam({ data }: { data: NewYear }) {
  const all = useMemo(() => data.allSuggestions ?? [], [data.allSuggestions]);
  const [area, setArea] = useState<string | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of all) m.set(s.area, (m.get(s.area) ?? 0) + 1);
    return m;
  }, [all]);
  const shown = area ? all.filter((s) => s.area === area) : all;
  const unnamed = all.filter((s) => !s.name).length;

  return (
    <Card className="p-5">
      <Head icon={Users} title={`From the team · ${all.length}`} subtitle={`Only Admins see this list.${unnamed ? ` ${unnamed} sent without a name.` : ''}`} tone="from-violet-500 to-purple-600" />
      {all.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-black/10 px-4 py-6 text-center text-sm text-zinc-500 dark:border-white/10">Nothing has come in yet.</p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setArea(null)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', !area ? 'border-brand bg-brand text-white' : 'border-black/10 text-zinc-600 dark:border-white/10 dark:text-zinc-300')}>All · {all.length}</button>
            {[...counts.entries()].map(([a, n]) => (
              <button key={a} type="button" onClick={() => setArea(a)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', area === a ? 'border-brand bg-brand text-white' : 'border-black/10 text-zinc-600 dark:border-white/10 dark:text-zinc-300')}>{a} · {n}</button>
            ))}
          </div>
          <ul className="mt-3 grid gap-2 md:grid-cols-2">
            {shown.map((s) => (
              <li key={s.id} className="rounded-xl border border-black/5 p-3 dark:border-white/10">
                <p className="text-xs text-zinc-500"><span className="font-medium text-zinc-800 dark:text-zinc-100">{s.name ?? 'No name'}</span> · {s.area} · {format(new Date(s.createdAt), 'd MMM')}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-zinc-700 dark:text-zinc-200">{s.text}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

export default function NewYearPage() {
  const { user } = useAuth();
  const { data, isLoading, error } = useNewYear();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const firstName = (user as any)?.name?.split(' ')[0] ?? 'there';

  // The banner's buttons land on a section; scroll there once the cards exist
  useEffect(() => {
    if (!data || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [data]);

  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-4 pb-10">
      <FestiveBanner firstName={firstName} page />
      {isLoading && <div className="grid gap-4 lg:grid-cols-2"><Card className="h-64 animate-pulse" /><Card className="h-64 animate-pulse" /></div>}
      {error && <Card className="p-5 text-sm text-rose-600">{(error as Error).message}</Card>}
      {data && (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-5">
            <div className="lg:col-span-3"><Resolutions data={data} /></div>
            <div className="lg:col-span-2"><Wall data={data} /></div>
          </div>
          <Ideas data={data} />
          {data.isAdmin && <FromTheTeam data={data} />}
        </>
      )}
    </div>
  );
}
