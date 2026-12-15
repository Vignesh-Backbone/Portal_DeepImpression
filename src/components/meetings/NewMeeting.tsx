'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useCalendarToday } from '@/components/fun/Flights';

const field = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-violet-900/40 dark:bg-surface-dark-2 dark:text-white';
const label = 'mb-1 block text-xs font-medium text-gray-600 dark:text-violet-200/70';
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
const split = (s: string) => [...new Set(s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];

/** The next full or half hour in India, as the form's starting time. */
function nextSlot() {
  const t = new Date(Math.ceil((Date.now() + 5 * 60_000) / 1_800_000) * 1_800_000 + 5.5 * 3_600_000).toISOString();
  return { date: t.slice(0, 10), time: t.slice(11, 16) };
}

interface ClientLite { id: string; name: string; contactName?: string | null; contactEmail?: string | null }

/** The "New meeting" button and its form: a Google Meet meeting with the team and people outside, from Desk. */
export function NewMeeting({ clients }: { clients: ClientLite[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover"><Video className="size-4" /> New meeting</button>
      {open && createPortal(<Form clients={clients} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function Form({ clients, onClose }: { clients: ClientLite[]; onClose: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: cal, isLoading } = useCalendarToday();
  const [key] = useState(newKey);
  const [slot, setSlot] = useState(nextSlot);
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [guests, setGuests] = useState('');
  const [client, setClient] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ meetLink: string | null; eventLink: string | null; invited: number } | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  const { data: staff = [] } = useQuery({
    queryKey: ['employees', 'meeting-picker'], staleTime: 300_000,
    queryFn: async (): Promise<{ id: string; name: string }[]> => { const r = await fetch('/api/employees?limit=100'); return r.ok ? (await r.json()).data : []; },
  });
  const { data: contacts = [] } = useQuery({
    queryKey: ['clients', client, 'contacts', 'meeting-picker'], enabled: !!client, staleTime: 60_000,
    queryFn: async (): Promise<{ name: string; email: string | null }[]> => { const r = await fetch(`/api/clients/${client}/contacts`); return r.ok ? (await r.json()).data : []; },
  });
  const main = clients.find((c) => c.id === client);
  const people = [...(main?.contactEmail ? [{ name: main.contactName || main.name, email: main.contactEmail }] : []), ...contacts]
    .filter((p): p is { name: string; email: string } => !!p.email).filter((p, i, a) => a.findIndex((q) => q.email.toLowerCase() === p.email.toLowerCase()) === i);
  const list = split(guests), bad = list.filter((g) => !EMAIL.test(g));
  const toggleGuest = (email: string) => { const e = email.toLowerCase(); setGuests((list.includes(e) ? list.filter((g) => g !== e) : [...list, e]).join(', ')); };
  const invited = staffIds.length + list.length;

  async function create() {
    setBusy(true);
    try {
      const r = await fetch('/api/me/calendar/meetings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, title, ...slot, minutes, staffIds, guests: list, note: note || undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(j.error ?? 'Could not create the meeting'); return; }
      setMade(j.data);
      void qc.invalidateQueries({ queryKey: ['me', 'calendar'] });
    } catch { toast.error('No connection. Check your calendar before trying again.'); } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="New meeting" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl dark:bg-surface-dark-3">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">{made ? 'Meeting created' : 'New meeting'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5"><X className="size-4" /></button>
        </div>
        {made ? (
          <div className="space-y-4 text-sm text-gray-700 dark:text-violet-100/85">
            <p>{made.invited ? `Google has mailed the invitation to ${made.invited} ${made.invited === 1 ? 'person' : 'people'}.` : 'It is on your calendar. Nobody else was invited.'}</p>
            {made.meetLink ? (
              <div className="flex items-center gap-2 rounded-lg bg-gray-50 p-3 dark:bg-white/5">
                <a href={made.meetLink} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate text-brand hover:underline">{made.meetLink}</a>
                <button type="button" onClick={() => void navigator.clipboard.writeText(made.meetLink!).then(() => toast.success('Link copied'), () => toast.error('Could not copy'))} className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-xs font-medium dark:border-violet-900/40"><Copy className="size-3.5" /> Copy</button>
              </div>
            ) : <p>Google is still making the Meet link. Open the event to see it.</p>}
            <div className="flex justify-end gap-2">
              {made.eventLink && <a href={made.eventLink} target="_blank" rel="noopener" className="rounded-lg border border-gray-200 px-3 py-2 font-medium dark:border-violet-900/40">Open in Google Calendar</a>}
              <button type="button" onClick={onClose} className="rounded-lg bg-brand px-3 py-2 font-semibold text-white hover:bg-brand-hover">Done</button>
            </div>
          </div>
        ) : isLoading ? <p className="py-6 text-center text-sm text-gray-500">Loading…</p>
        : !cal?.canCreate ? (
          <div className="space-y-4 text-sm text-gray-700 dark:text-violet-100/85">
            <p>{cal?.connected ? 'Your calendar is connected for reading only. Connect it once more so Desk may create meetings for you.' : 'Connect your Google Calendar once, and you can create Google Meet meetings from here.'}</p>
            <a href="/api/me/calendar/connect" className="inline-flex rounded-lg bg-brand px-3 py-2 font-semibold text-white hover:bg-brand-hover">Connect Google Calendar</a>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void create(); }} className="space-y-4">
            <div><label className={label} htmlFor="nm-title">Title</label><input id="nm-title" autoFocus required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={field} placeholder="Brand name and topic" /></div>
            <div className="grid grid-cols-3 gap-3">
              <div><label className={label} htmlFor="nm-date">Date</label><input id="nm-date" type="date" required value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} className={field} /></div>
              <div><label className={label} htmlFor="nm-time">Time (India)</label><input id="nm-time" type="time" required value={slot.time} onChange={(e) => setSlot({ ...slot, time: e.target.value })} className={field} /></div>
              <div><label className={label} htmlFor="nm-len">Length</label><select id="nm-len" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field}>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select></div>
            </div>
            <div>
              <span className={label}>From the team</span>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {staff.filter((s) => s.id !== user?.id).map((s) => {
                  const on = staffIds.includes(s.id);
                  return <button key={s.id} type="button" aria-pressed={on} onClick={() => setStaffIds(on ? staffIds.filter((x) => x !== s.id) : [...staffIds, s.id])} className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', on ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-violet-900/40 dark:text-violet-200')}>{s.name}</button>;
                })}
              </div>
            </div>
            <div>
              <label className={label} htmlFor="nm-guests">From outside (emails, with a comma between them)</label>
              <textarea id="nm-guests" rows={2} value={guests} onChange={(e) => setGuests(e.target.value)} className={field} placeholder="name@brand.com" />
              {bad.length > 0 && <p className="mt-1 text-xs text-red-600 dark:text-red-400">Not an email: {bad.join(', ')}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <select aria-label="Pick people from a client" value={client} onChange={(e) => setClient(e.target.value)} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs dark:border-violet-900/40 dark:bg-surface-dark-2"><option value="">Pick from a client…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                {people.map((p) => <button key={p.email} type="button" title={p.email} aria-pressed={list.includes(p.email.toLowerCase())} onClick={() => toggleGuest(p.email)} className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', list.includes(p.email.toLowerCase()) ? 'border-brand bg-brand text-white' : 'border-gray-200 text-gray-700 dark:border-violet-900/40 dark:text-violet-200')}>{p.name}</button>)}
                {client && !people.length && <span className="text-xs text-gray-500">No contact email saved for this client.</span>}
              </div>
            </div>
            <div><label className={label} htmlFor="nm-note">Note (everyone invited sees it)</label><textarea id="nm-note" rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className={field} /></div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-gray-500 dark:text-violet-300/60">{invited ? 'Google mails the invitation as soon as you press the button.' : 'Nobody is invited yet.'}</p>
              <button type="submit" disabled={busy || !title.trim() || bad.length > 0} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50">{busy && <Loader2 className="size-4 animate-spin" />}{invited ? `Create and invite ${invited}` : 'Create'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
