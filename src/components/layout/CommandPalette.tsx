'use client';

import { useEffect, useMemo, useRef, useState, type ElementType } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Building2, CalendarDays, CheckSquare, CornerDownLeft, FileText, KeyRound, LayoutDashboard, Megaphone, PartyPopper, Search, Settings, Sparkles, Umbrella, User, Users, BookOpen } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';
import { detectIntent, prettyType, SUGGESTIONS, type Intent } from '@/lib/ask/intents';

const PAGES: { label: string; href: string; icon: ElementType; words: string }[] = [
  { label: 'Dashboard',        href: '/dashboard',         icon: LayoutDashboard, words: 'home dashboard' },
  { label: 'Task Board',       href: '/tasks',             icon: CheckSquare,     words: 'tasks board kanban work' },
  { label: 'My Time',          href: '/attendance',        icon: CalendarDays,    words: 'attendance clock time calendar' },
  { label: 'Time Off',         href: '/attendance/leaves', icon: Umbrella,        words: 'leave leaves time off apply' },
  { label: 'Holidays',         href: '/holidays',          icon: PartyPopper,     words: 'holidays festival' },
  { label: 'Payslips',         href: '/payslips',          icon: FileText,        words: 'payslip salary pay' },
  { label: 'Client Directory', href: '/clients',           icon: Building2,       words: 'clients customers' },
  { label: 'Passwords',        href: '/vault',             icon: KeyRound,        words: 'passwords vault logins' },
  { label: 'People Directory', href: '/hr',                icon: Users,           words: 'people team employees directory' },
  { label: 'Announcements',    href: '/communication',     icon: Megaphone,       words: 'announcements news polls' },
  { label: 'My profile',       href: '/profile',           icon: User,            words: 'profile me badges' },
  { label: 'Settings',         href: '/settings',          icon: Settings,        words: 'settings preferences theme' },
];

interface Item { key: string; label: string; sub?: string; href: string; icon?: ElementType; avatar?: { name: string; url: string | null } }

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('Could not load');
  return r.json() as Promise<T>;
}

const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const niceDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** The answer to a quick question, worked out from the portal's own data. */
function useAnswer(intent: Intent | null) {
  return useQuery({
    queryKey: ['ask', intent],
    enabled: !!intent,
    staleTime: 30_000,
    queryFn: async (): Promise<{ text: string; lines?: { label: string; href?: string }[]; href?: string }> => {
      switch (intent) {
        case 'leave': {
          const { data } = await getJson<{ data: { leaveBalances: { type: string; remaining: number }[] } }>('/api/employees/me');
          const left = data.leaveBalances.filter((b) => b.remaining > 0 || b.type === 'EARNED');
          if (!left.length) return { text: 'No leave balance is set up for you yet.', href: '/attendance/leaves' };
          return { text: 'Here is what you have left:', lines: left.map((b) => ({ label: `${prettyType(b.type)}: ${b.remaining} day${b.remaining === 1 ? '' : 's'}` })), href: '/attendance/leaves' };
        }
        case 'due':
        case 'overdue': {
          const { data } = await getJson<{ data: { id: string; title: string; dueDate: string | null; status: string }[] }>(`/api/tasks?myTasks=true&dueRange=${intent === 'due' ? 'this_week' : 'overdue'}&limit=50`);
          const open = data.filter((t) => !['DONE', 'CLOSED'].includes(t.status)).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
          if (!open.length) return { text: intent === 'due' ? 'Nothing of yours is due this week. 🎉' : 'Nothing overdue. Nice work!', href: '/tasks' };
          return {
            text: intent === 'due' ? `${open.length} task${open.length === 1 ? ' is' : 's are'} due this week:` : `${open.length} task${open.length === 1 ? ' is' : 's are'} overdue:`,
            lines: open.slice(0, 5).map((t) => ({ label: `${t.title}${t.dueDate ? ` · ${niceDate(t.dueDate)}` : ''}`, href: `/tasks?task=${t.id}` })),
            href: '/tasks',
          };
        }
        case 'away': {
          const d = istToday();
          const { data } = await getJson<{ data: { days: Record<string, { name: string; half: boolean }[]> } }>(`/api/attendance/away?from=${d}&to=${d}`);
          const list = data.days[d] ?? [];
          return list.length
            ? { text: `${list.length} ${list.length === 1 ? 'person is' : 'people are'} away today:`, lines: list.map((p) => ({ label: `${p.name}${p.half ? ' (half day)' : ''}` })), href: '/attendance' }
            : { text: 'Everyone is in today.', href: '/attendance' };
        }
        case 'hours': {
          const t = await getJson<{ isActive: boolean; totalWorkedDisplay: string; firstClockIn: string | null }>('/api/attendance/today');
          if (!t.firstClockIn) return { text: "You haven't clocked in today yet. Open your ID card in the top bar to swipe in.", href: '/attendance' };
          return { text: `${t.totalWorkedDisplay} so far today${t.isActive ? ' — you are on the clock now' : ''}. First in at ${new Date(t.firstClockIn).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`, href: '/attendance' };
        }
        case 'holiday': {
          const { data } = await getJson<{ data: { name: string; date: string; daysAway: number }[] }>('/api/holidays?upcoming=3');
          if (!data.length) return { text: 'No holidays are scheduled yet.', href: '/holidays' };
          return { text: 'Coming up:', lines: data.map((h) => ({ label: `${h.name} · ${niceDate(h.date)}${h.daysAway === 0 ? ' (today)' : h.daysAway === 1 ? ' (tomorrow)' : ` (in ${h.daysAway} days)`}` })), href: '/holidays' };
        }
        case 'streak': {
          const { data } = await getJson<{ data: { streak: { days: number }; pixel: { closed: number; goal: number; stage: string } } }>('/api/fun/home');
          return { text: `Your streak is ${data.streak.days} working day${data.streak.days === 1 ? '' : 's'}. Pixel is a ${data.pixel.stage} — the team has finished ${data.pixel.closed} of ${data.pixel.goal} tasks this week.`, href: '/dashboard' };
        }
        case 'birthday': {
          const { data } = await getJson<{ data: { birthdays: { today: { name: string }[]; next: { name: string; daysAway: number } | null } } }>('/api/fun/home');
          const b = data.birthdays;
          if (b.today.length) return { text: `🎂 Today: ${b.today.map((x) => x.name).join(', ')}. Wish them on the Dashboard!`, href: '/dashboard' };
          if (b.next) return { text: `Next up: ${b.next.name} in ${b.next.daysAway} day${b.next.daysAway === 1 ? '' : 's'}.`, href: '/dashboard' };
          return { text: 'No birthdays in the next week.' };
        }
        default:
          return { text: '' };
      }
    },
  });
}

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/** ⌘K / Ctrl+K: search tasks, people and pages, or ask a quick question. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dq = useDebounced(q.trim(), 200);
  const intent = detectIntent(q);
  const answer = useAnswer(intent);
  const searching = dq.length >= 2 && !intent;

  const tasks = useQuery({
    queryKey: ['palette', 'tasks', dq], enabled: open && searching, staleTime: 30_000,
    queryFn: () => getJson<{ data: { id: string; title: string; humanId: string; status: string }[] }>(`/api/tasks?search=${encodeURIComponent(dq)}&limit=6`).then((r) => r.data.slice(0, 6)),
  });
  const people = useQuery({
    queryKey: ['palette', 'people', dq], enabled: open && searching, staleTime: 60_000,
    queryFn: () => getJson<{ data: { id: string; name: string; designation: string | null; avatarUrl: string | null }[] }>(`/api/employees?search=${encodeURIComponent(dq)}&limit=5`).then((r) => r.data.slice(0, 5)),
  });

  const more = useQuery({
    queryKey: ['palette', 'more', dq], enabled: open && searching, staleTime: 60_000,
    queryFn: () => getJson<{ data: {
      clients: { id: string; name: string; industry: string | null }[];
      announcements: { id: string; title: string }[];
      wiki: { id: string; title: string; category: string }[];
    } }>(`/api/search?q=${encodeURIComponent(dq)}`).then((r) => r.data),
  });

  useEffect(() => { if (open) { setQ(''); setActive(0); setTimeout(() => input.current?.focus(), 30); } }, [open]);

  const pages = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? PAGES.filter((p) => p.label.toLowerCase().includes(s) || p.words.includes(s)) : PAGES.slice(0, 6));
  }, [q]);

  const items: Item[] = useMemo(() => [
    ...(answer.data?.href && intent ? [{ key: 'answer', label: 'Open the full page', href: answer.data.href, icon: ArrowRight }] : []),
    ...(searching ? (tasks.data ?? []).map((t) => ({ key: `t${t.id}`, label: t.title, sub: t.humanId, href: `/tasks?task=${t.id}`, icon: CheckSquare })) : []),
    ...(searching ? (people.data ?? []).map((p) => ({ key: `p${p.id}`, label: p.name, sub: p.designation ?? undefined, href: `/hr/${p.id}`, avatar: { name: p.name, url: p.avatarUrl } })) : []),
    ...(searching ? (more.data?.clients ?? []).map((c) => ({ key: `c${c.id}`, label: c.name, sub: c.industry ?? undefined, href: `/clients/${c.id}`, icon: Building2 })) : []),
    ...(searching ? (more.data?.announcements ?? []).map((a) => ({ key: `a${a.id}`, label: a.title, href: `/communication?announcement=${a.id}`, icon: Megaphone })) : []),
    ...(searching ? (more.data?.wiki ?? []).map((w) => ({ key: `w${w.id}`, label: w.title, sub: w.category, href: `/communication?tab=wiki&page=${w.id}`, icon: BookOpen })) : []),
    ...pages.map((p) => ({ key: `g${p.href}`, label: p.label, href: p.href, icon: p.icon })),
  ], [answer.data, intent, searching, tasks.data, people.data, more.data, pages]);

  useEffect(() => { setActive(0); }, [q]);
  const go = (href: string) => { onClose(); router.push(href); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && items[active]) { e.preventDefault(); go(items[active].href); }
  };

  if (typeof document === 'undefined') return null;
  let idx = -1;
  const row = (it: Item) => {
    idx++;
    const i = idx;
    const Icon = it.icon;
    return (
      <button key={it.key} type="button" onMouseEnter={() => setActive(i)} onClick={() => go(it.href)}
        className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', i === active ? 'bg-brand/10 text-zinc-950 dark:bg-white/10 dark:text-white' : 'text-zinc-700 dark:text-zinc-300')}>
        {it.avatar
          ? <span className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-violet-100 text-[10px] font-semibold text-violet-700 dark:text-violet-300">{it.avatar.url ? <img src={it.avatar.url} alt="" className="size-full object-cover" /> : getInitials(it.avatar.name)}</span>
          : Icon && <Icon className="size-4 shrink-0 text-zinc-400" />}
        <span className="min-w-0 flex-1 truncate">{it.label}</span>
        {it.sub && <span className="shrink-0 truncate font-mono text-[11px] text-zinc-400">{it.sub}</span>}
        {i === active && <CornerDownLeft className="size-3.5 shrink-0 text-zinc-400" />}
      </button>
    );
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] flex items-start justify-center px-3 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
          <div className="absolute inset-0 bg-zinc-950/30 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div role="dialog" aria-label="Search and ask" onKeyDown={onKey}
            initial={{ y: -10, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: -10, scale: 0.98 }} transition={{ duration: 0.14 }}
            className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl dark:border-white/10 dark:bg-surface-dark-2">
            <div className="flex items-center gap-3 border-b border-black/5 px-4 dark:border-white/10">
              {intent ? <Sparkles className="size-4 shrink-0 text-brand" /> : <Search className="size-4 shrink-0 text-zinc-400" />}
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks, people, clients, wiki… or ask “what's due this week?”"
                className="h-12 w-full bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-white" />
              <kbd className="shrink-0 rounded border border-black/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 dark:border-white/10">Esc</kbd>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {intent && (
                <div className="mb-2 rounded-xl border border-brand/20 bg-gradient-to-br from-brand/10 to-fuchsia-500/5 p-3">
                  <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-brand"><Sparkles className="size-3" /> Quick answer</p>
                  {answer.isLoading ? <div className="h-5 w-2/3 animate-pulse rounded bg-brand/10" />
                    : answer.isError ? <p className="text-sm text-zinc-600 dark:text-zinc-300">I couldn&apos;t get that just now. Try again in a moment.</p>
                    : (
                      <>
                        <p className="text-sm font-medium text-zinc-900 dark:text-white">{answer.data?.text}</p>
                        {answer.data?.lines && (
                          <ul className="mt-1.5 space-y-1">
                            {answer.data.lines.map((l, i) => (
                              <li key={i} className="text-sm text-zinc-600 dark:text-zinc-300">
                                {l.href ? <button type="button" onClick={() => go(l.href!)} className="text-left hover:text-brand hover:underline">• {l.label}</button> : <>• {l.label}</>}
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                </div>
              )}

              {!q.trim() && (
                <div className="mb-2">
                  <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Try asking</p>
                  <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                    {SUGGESTIONS.map((s) => (
                      <button key={s.q} type="button" onClick={() => setQ(s.q)} className="rounded-full border border-black/10 px-2.5 py-1 text-xs text-zinc-600 hover:border-brand/40 hover:text-brand dark:border-white/10 dark:text-zinc-300">{s.q}</button>
                    ))}
                  </div>
                </div>
              )}

              {items.filter((i) => i.key === 'answer').map(row)}
              {searching && (tasks.data?.length ?? 0) > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Tasks</p>}
              {items.filter((i) => i.key.startsWith('t')).map(row)}
              {searching && (people.data?.length ?? 0) > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">People</p>}
              {items.filter((i) => i.key.startsWith('p')).map(row)}
              {searching && (more.data?.clients.length ?? 0) > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Clients</p>}
              {items.filter((i) => i.key.startsWith('c')).map(row)}
              {searching && (more.data?.announcements.length ?? 0) > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Announcements</p>}
              {items.filter((i) => i.key.startsWith('a') && i.key !== 'answer').map(row)}
              {searching && (more.data?.wiki.length ?? 0) > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Wiki</p>}
              {items.filter((i) => i.key.startsWith('w')).map(row)}
              {pages.length > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Go to</p>}
              {items.filter((i) => i.key.startsWith('g')).map(row)}
              {searching && !tasks.isLoading && !people.isLoading && !more.isLoading && !(tasks.data?.length) && !(people.data?.length) && !(more.data?.clients.length) && !(more.data?.announcements.length) && !(more.data?.wiki.length) && pages.length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-zinc-500">Nothing found for “{q}”.</p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
