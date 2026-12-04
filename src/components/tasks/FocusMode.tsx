'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Headphones, Pause, Play, RotateCcw, Timer, VolumeX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { celebrate } from '@/lib/fun/client';

const LENGTHS = [25, 50] as const;

/** Soft brown noise made in the browser (no files, nothing to download). */
function useBrownNoise() {
  const ctx = useRef<AudioContext | null>(null);
  const node = useRef<AudioBufferSourceNode | null>(null);
  const [on, setOn] = useState(false);
  const stop = () => { try { node.current?.stop(); } catch { /* already stopped */ } node.current = null; setOn(false); };
  const start = () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx.current ??= new Ctx();
      const c = ctx.current;
      const buf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; }
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const gain = c.createGain(); gain.gain.value = 0.18;
      src.connect(gain).connect(c.destination); src.start();
      node.current = src; setOn(true);
    } catch { setOn(false); }
  };
  useEffect(() => () => { try { node.current?.stop(); } catch { /* ignore */ } void ctx.current?.close(); }, []);
  return { on, toggle: () => (on ? stop() : start()), stop };
}

/**
 * Focus mode for one task: a full-screen timer with the task in front of you,
 * optional brown noise, and a small celebration when the session ends.
 */
export function FocusMode({ open, onClose, title, humanId, taskId }: { open: boolean; onClose: () => void; title: string; humanId?: string; /** When set, focused time is logged on this task. */ taskId?: string }) {
  const [mins, setMins] = useState<(typeof LENGTHS)[number]>(25);
  // Time actually spent focusing that hasn't been logged on the task yet
  const unlogged = useRef(0);
  const lastTick = useRef<number | null>(null);
  const [logged, setLogged] = useState(0);
  const queryClient = useQueryClient();

  /** Logs the focused time on the task. A full session always counts; leaving early counts from 5 minutes. */
  const logTime = (minMinutes: number) => {
    const m = Math.floor(unlogged.current / 60000);
    if (!taskId || m < minMinutes || m < 1) return;
    unlogged.current -= m * 60000;
    void fetch(`/api/tasks/${taskId}/focus`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ minutes: Math.min(240, m) }) })
      .then((r) => {
        if (!r.ok) return;
        setLogged((v) => v + m);
        void queryClient.invalidateQueries({ queryKey: ['tasks', 'detail', taskId] });
        void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      })
      .catch(() => { /* offline: the time just isn't logged */ });
  };
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const endAt = useRef<number | null>(null);
  const noise = useBrownNoise();

  useEffect(() => { if (open) { setLeft(mins * 60); setRunning(false); setDone(false); endAt.current = null; unlogged.current = 0; lastTick.current = null; setLogged(0); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running) return;
    endAt.current ??= Date.now() + left * 1000;
    lastTick.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      if (lastTick.current) unlogged.current += Math.min(5000, now - lastTick.current); // ignore sleeps/background gaps
      lastTick.current = now;
      const s = Math.max(0, Math.round((endAt.current! - now) / 1000));
      setLeft(s);
      if (s === 0) {
        setRunning(false); setDone(true); endAt.current = null; noise.stop(); lastTick.current = null;
        logTime(1);
        celebrate({ count: 140 });
        try { localStorage.setItem('di-focus-sessions', String(Number(localStorage.getItem('di-focus-sessions') || 0) + 1)); } catch { /* ignore */ }
      }
    }, 500);
    return () => { clearInterval(id); lastTick.current = null; };
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { noise.stop(); logTime(5); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  // The countdown in the browser tab while focusing; the normal title comes back afterwards
  const savedTitle = useRef<string | null>(null);
  useEffect(() => {
    if (open && running) {
      savedTitle.current ??= document.title;
      document.title = `${fmt(left)} · Focus`;
    } else if (savedTitle.current !== null) {
      document.title = savedTitle.current;
      savedTitle.current = null;
    }
  }, [open, running, left]);

  if (!open || typeof document === 'undefined') return null;
  const total = mins * 60;
  const pct = 1 - left / total;
  const R = 120, C = 2 * Math.PI * R;
  const pickLength = (m: (typeof LENGTHS)[number]) => { setMins(m); setLeft(m * 60); setRunning(false); setDone(false); endAt.current = null; };
  const toggle = () => { if (running) { endAt.current = null; setRunning(false); } else { setDone(false); if (left === 0) setLeft(total); setRunning(true); } };
  const reset = () => { setRunning(false); setDone(false); endAt.current = null; setLeft(total); };
  const close = () => { noise.stop(); logTime(5); onClose(); };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Focus mode" className="fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden bg-[#0b0817] px-4 text-white">
      <div aria-hidden className="pointer-events-none absolute -left-32 -top-32 size-[28rem] rounded-full bg-brand/30 blur-3xl motion-safe:animate-[blob_14s_ease-in-out_infinite]" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -right-24 size-[30rem] rounded-full bg-fuchsia-600/20 blur-3xl motion-safe:animate-[blob_18s_ease-in-out_infinite_reverse]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:repeating-radial-gradient(circle_at_50%_50%,transparent_0_38px,white_38px_39px)]" />

      <button onClick={close} className="absolute right-5 top-5 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20"><X className="size-4" /> Leave focus</button>

      <div className="relative flex flex-col items-center text-center">
        <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-white/70"><Timer className="size-3.5" /> Focus mode {humanId && <span className="font-mono">· {humanId}</span>}</p>
        <h2 className="mb-8 max-w-xl text-balance text-2xl font-semibold leading-tight sm:text-3xl">{title}</h2>

        <div className="relative size-[280px]">
          <svg viewBox="0 0 280 280" className="size-full -rotate-90">
            <circle cx="140" cy="140" r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
            <circle cx="140" cy="140" r={R} fill="none" stroke="url(#focusGrad)" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct)} className="transition-[stroke-dashoffset] duration-500" />
            <defs><linearGradient id="focusGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#A684FF" /><stop offset="100%" stopColor="#E879F9" /></linearGradient></defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-6xl font-semibold tabular-nums tracking-tight">{fmt(left)}</span>
            <span className="mt-1 text-sm text-white/60">{done ? 'Session done — take a 5 minute break' : running ? 'Stay with it' : 'Ready when you are'}</span>
            {logged > 0 && <span className="mt-1 text-xs font-medium text-emerald-300">{logged} min logged on this task</span>}
          </div>
        </div>

        <div className="mt-8 flex items-center gap-3">
          <button onClick={reset} aria-label="Reset" className="flex size-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><RotateCcw className="size-4" /></button>
          <button onClick={toggle} className="inline-flex h-14 min-w-36 items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-semibold text-zinc-900 shadow-lg shadow-brand/30 transition-transform active:scale-95">
            {running ? <><Pause className="size-5" /> Pause</> : <><Play className="size-5" /> {done ? 'Again' : left < total ? 'Resume' : 'Start'}</>}
          </button>
          <button onClick={noise.toggle} aria-pressed={noise.on} aria-label={noise.on ? 'Turn off brown noise' : 'Play brown noise'} className={cn('flex size-11 items-center justify-center rounded-full', noise.on ? 'bg-brand text-white' : 'bg-white/10 hover:bg-white/20')}>
            {noise.on ? <Headphones className="size-4" /> : <VolumeX className="size-4" />}
          </button>
        </div>

        <div className="mt-6 flex gap-1 rounded-full bg-white/10 p-1 text-sm">
          {LENGTHS.map((m) => (
            <button key={m} onClick={() => pickLength(m)} disabled={running} className={cn('rounded-full px-4 py-1.5 font-medium transition-colors disabled:opacity-50', mins === m ? 'bg-white text-zinc-900' : 'text-white/70 hover:text-white')}>{m} min</button>
          ))}
        </div>
        <p className="mt-6 text-xs text-white/40">The timer shows in your browser tab. Esc leaves focus.{taskId ? ' Finished sessions (or 5+ minutes when you leave) are logged as time on this task.' : ''}</p>
      </div>
    </div>,
    document.body,
  );
}

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
