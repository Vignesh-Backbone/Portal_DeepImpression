'use client';

import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BeebiIcon } from './BeebiIcon';

interface Turn { role: 'user' | 'assistant'; text: string; error?: boolean }

const STARTERS = ['What is overdue for me?', 'Who are the top performers this week?', 'Any meeting action points pending for my brands?', 'How many leaves do I have left?'];

/** Beebi, the Desk assistant: a button at the bottom right that opens a small chat. It answers only from Desk. */
export function Beebi() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns, busy]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next = [...turns, { role: 'user' as const, text: question }];
    setTurns(next); setText(''); setBusy(true);
    try {
      const r = await fetch('/api/beebi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.filter((t) => !t.error).map(({ role, text }) => ({ role, text })) }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setTurns([...next, { role: 'assistant', text: j.data.answer }]); setLeft(j.data.left); }
      else setTurns([...next, { role: 'assistant', text: j.error ?? 'Beebi could not answer just now.', error: true }]);
    } catch {
      setTurns([...next, { role: 'assistant', text: 'Beebi could not be reached.', error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close Beebi' : 'Ask Beebi'}
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#1E1850] shadow-lg ring-2 ring-amber-300/70 transition hover:scale-105 lg:bottom-6 lg:right-6">
        {open ? <X className="h-6 w-6 text-white" /> : <BeebiIcon className="h-10 w-10" />}
      </button>

      {open && (
        <div className="fixed bottom-36 right-4 z-40 flex h-[min(560px,70vh)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl dark:border-white/10 dark:bg-surface-dark-2 lg:bottom-24 lg:right-6">
          <div className="flex items-center gap-3 bg-gradient-to-r from-[#1E1850] to-[#4B3FB5] px-4 py-3 text-white">
            <BeebiIcon className="h-9 w-9" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Beebi</p>
              <p className="truncate text-[11px] text-indigo-100/80">Answers from what Desk shows you</p>
            </div>
            {left !== null && <span className="text-[11px] text-indigo-100/80">{left} left today</span>}
          </div>

          <div className="custom-scrollbar flex-1 space-y-3 overflow-y-auto p-4">
            {!turns.length && (
              <div className="space-y-2">
                <p className="text-sm text-gray-600 dark:text-violet-200/80">Hi! I&apos;m Beebi. Ask me about your tasks, scores, attendance, leaves, meetings or brands in Desk.</p>
                {STARTERS.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="block w-full rounded-lg border border-gray-200 px-3 py-2 text-left text-xs text-gray-700 hover:bg-gray-50 dark:border-white/10 dark:text-violet-100/85 dark:hover:bg-white/5">{s}</button>
                ))}
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={cn('flex gap-2', t.role === 'user' && 'justify-end')}>
                {t.role === 'assistant' && <BeebiIcon className="mt-0.5 h-6 w-6 shrink-0" />}
                <p className={cn('max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm',
                  t.role === 'user' ? 'bg-brand text-white' : t.error ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-gray-100 text-gray-800 dark:bg-white/5 dark:text-violet-100/90')}>{t.text}</p>
              </div>
            ))}
            {busy && <div className="flex items-center gap-2 text-xs text-gray-500"><BeebiIcon className="h-6 w-6 animate-bounce" />Looking in Desk…</div>}
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="flex items-center gap-2 border-t border-gray-100 p-3 dark:border-white/10">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Ask Beebi…"
              className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-brand dark:border-white/10 dark:text-white" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="rounded-lg bg-brand p-2 text-white disabled:opacity-40"><Send className="h-4 w-4" /></button>
          </form>
        </div>
      )}
    </>
  );
}
