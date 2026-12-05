'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Cake, Gift, Send } from 'lucide-react';
import { cn } from '@/lib/utils';
import { celebrate } from '@/lib/fun/client';
import { useSendWish, type FunHome } from '@/hooks/useFunHome';

/**
 * On someone's birthday their photo fills a banner at the top of everyone's Home,
 * with a "Wish" button. The birthday person sees the wishes people sent.
 */
export function BirthdaySpotlight({ people }: { people: FunHome['birthdays']['today'] | undefined }) {
  const fired = useRef(false);
  useEffect(() => {
    if (!people?.length || fired.current) return;
    fired.current = true;
    const day = people[0].date;
    try {
      // Confetti once per day per browser
      if (localStorage.getItem('di-bday-confetti') !== day) {
        localStorage.setItem('di-bday-confetti', day);
        setTimeout(() => celebrate({ count: 160, spread: 85, y: 160 }), 500);
      }
      // "Remind me" from the countdown tile
      for (const p of people) {
        const k = `di-bday-remind:${p.userId}:${p.date}`;
        if (!p.isMe && localStorage.getItem(k) === '1') {
          localStorage.setItem(k, 'done');
          toast(`🎂 It's ${p.name.split(' ')[0]}'s birthday today — you asked to be reminded.`);
        }
      }
    } catch { /* storage blocked */ }
  }, [people]);

  if (!people?.length) return null;
  return (
    <div className="flex flex-col gap-4">
      {people.map((p) => <Spotlight key={p.userId} p={p} />)}
    </div>
  );
}

function Spotlight({ p }: { p: FunHome['birthdays']['today'][number] }) {
  const send = useSendWish();
  const [text, setText] = useState('');
  const first = p.name.split(' ')[0];

  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#FF8A5B] via-[#DD2A7B] to-[#7A35F0] text-white shadow-lg shadow-fuchsia-900/20">
      <div aria-hidden className="pointer-events-none absolute inset-0 text-white opacity-20 [background-image:repeating-radial-gradient(circle_at_100%_0%,transparent_0_26px,currentColor_26px_27px)]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 size-72 rounded-full bg-amber-300/30 blur-3xl" />
      <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-7">
        <div className="relative shrink-0 self-center sm:self-auto">
          <div className="size-28 overflow-hidden rounded-full border-4 border-white shadow-xl ring-8 ring-white/25 sm:size-32">
            {p.avatarUrl
              ? <img src={p.avatarUrl} alt={p.name} className="size-full object-cover" />
              : <span className="flex size-full items-center justify-center bg-white/20 text-4xl font-semibold">{first.charAt(0)}</span>}
          </div>
          <span className="absolute -bottom-1 -right-1 flex size-10 items-center justify-center rounded-full bg-white text-xl shadow-md">🎂</span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-white/80"><Cake className="size-3.5" /> Today at Backbone Dungeon</p>
          <h2 className="mt-1 text-3xl font-semibold tracking-tight">{p.isMe ? `Happy birthday, ${first}! 🎉` : `Happy birthday, ${first}!`}</h2>

          {p.isMe ? (
            <div className="mt-3">
              <p className="text-sm text-white/90">{p.wishCount ? `${p.wishCount} ${p.wishCount === 1 ? 'person has' : 'people have'} wished you so far:` : 'The whole team is wishing you a wonderful day.'}</p>
              {p.wishes.length > 0 && (
                <ul className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto">
                  {p.wishes.map((w, i) => (
                    <li key={i} className="rounded-xl bg-white/15 px-3 py-1.5 text-sm backdrop-blur-sm"><b>{w.from}</b>{w.text ? `: ${w.text}` : ' 🎉'}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : p.iWished ? (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1.5 text-sm font-medium backdrop-blur-sm"><Gift className="size-4" /> You wished {first} · {p.wishCount} {p.wishCount === 1 ? 'wish' : 'wishes'} so far</p>
          ) : (
            <form
              className="mt-3 flex max-w-lg flex-col gap-2 sm:flex-row"
              onSubmit={(e) => { e.preventDefault(); send.mutate({ userId: p.userId, text: text.trim() || undefined }, { onSuccess: () => celebrate({ count: 80, y: 200 }) }); }}
            >
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={140}
                placeholder={`Write ${first} a wish (optional)`}
                className="h-10 min-w-0 flex-1 rounded-xl border border-white/30 bg-white/15 px-3 text-sm text-white placeholder:text-white/70 focus:border-white focus:outline-none focus:ring-2 focus:ring-white/50"
              />
              <button disabled={send.isPending} className={cn('inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-fuchsia-700 shadow-sm transition-transform active:scale-[0.97]', send.isPending && 'opacity-70')}>
                <Send className="size-4" /> Wish {first}
              </button>
            </form>
          )}
          {!p.isMe && !p.iWished && p.wishCount > 0 && <p className="mt-2 text-xs text-white/80">{p.wishCount} {p.wishCount === 1 ? 'teammate has' : 'teammates have'} wished {first} already.</p>}
        </div>
      </div>
    </section>
  );
}
