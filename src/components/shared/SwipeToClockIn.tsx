'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { Check, ChevronsRight, Loader2 } from 'lucide-react';
import { cn, getInitials } from '@/lib/utils';

const READER = 44; // width of the card reader on the right
const PAD = 4;

interface SwipeToClockInProps {
  name:        string;
  avatarUrl?:  string | null;
  /** Runs when the card reaches the reader. Reject (throw) to send the card back. */
  onComplete:  () => Promise<unknown>;
  label?:      string;
  doneLabel?:  string;
  done?:       boolean;
  size?:       'sm' | 'lg';
  className?:  string;
}

/** A mini ID card you drag into a card reader. Enter or Space on the card does the same, for keyboards. */
export function SwipeToClockIn({ name, avatarUrl, onComplete, label = 'Swipe to clock in', doneLabel = 'Clocked in', done = false, size = 'sm', className }: SwipeToClockInProps) {
  const track = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const thumb = size === 'lg' ? 128 : 100;
  const x = useMotionValue(0);
  const [max, setMax] = useState(0);
  const [busy, setBusy] = useState(false);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => setMax(Math.max(0, el.clientWidth - thumb - READER - PAD * 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [thumb]);

  useEffect(() => { if (done) x.set(max); }, [done, max, x]);

  const fill = useTransform(x, (v) => v + thumb + PAD);
  const hint = useTransform(x, [0, Math.max(1, max * 0.55)], [1, 0]);

  const back = () => animate(x, 0, reduce ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 22 });

  const finish = async () => {
    if (busy || done) return;
    setBusy(true);
    animate(x, max, reduce ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 32 });
    try {
      await onComplete();
      setBurst((n) => n + 1);
    } catch {
      back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={track}
      className={cn(
        'relative select-none overflow-hidden rounded-xl border-2 transition-colors',
        done ? 'border-solid border-emerald-500/50 bg-emerald-500/[0.06]' : 'border-dashed border-black/10 bg-zinc-50 dark:border-white/10 dark:bg-white/[0.03]',
        size === 'lg' ? 'h-[78px]' : 'h-[62px]',
        className,
      )}
    >
      <motion.div aria-hidden style={{ width: fill }} className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500/0 via-emerald-500/10 to-emerald-500/25" />

      <motion.span
        aria-hidden
        style={{ opacity: done ? 1 : hint, left: done ? PAD : thumb + PAD * 3, right: READER + PAD }}
        className="absolute inset-y-0 flex items-center justify-center gap-1.5 px-2 text-sm font-semibold"
      >
        {done
          ? <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><Check className="size-4" />{doneLabel}</span>
          : <span className="shimmer-text inline-flex items-center gap-1 whitespace-nowrap">{label}<ChevronsRight className="size-4 text-zinc-400" /></span>}
      </motion.span>

      {/* The card reader */}
      <div aria-hidden className="absolute inset-y-0 right-0 flex items-center justify-center bg-zinc-900 dark:bg-black" style={{ width: READER }}>
        <span className="h-3/5 w-1.5 rounded-full bg-black shadow-[inset_0_0_3px_rgba(255,255,255,0.25)] dark:bg-zinc-800" />
        <span className={cn('absolute right-2 top-2 size-2 rounded-full', done ? 'bg-emerald-400 shadow-[0_0_10px_2px_rgba(52,211,153,0.7)]' : 'animate-pulse bg-rose-500 shadow-[0_0_8px_1px_rgba(244,63,94,0.7)]')} />
      </div>

      {!done && (
        <motion.button
          type="button"
          drag={busy ? false : 'x'}
          dragConstraints={{ left: 0, right: max }}
          dragElastic={0.03}
          dragMomentum={false}
          style={{ x, width: thumb }}
          onDragEnd={() => { if (x.get() >= max * 0.85) void finish(); else back(); }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void finish(); } }}
          aria-label={`${label}. Drag the card to the reader, or press Enter.`}
          className="absolute bottom-1 left-1 top-1 z-10 flex cursor-grab touch-none items-center gap-2 rounded-lg border-t-[7px] border-brand bg-white px-2 text-left text-zinc-900 shadow-md ring-1 ring-black/5 active:cursor-grabbing dark:text-gray-100"
        >
          <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-gradient-to-br from-brand to-violet-700 text-[11px] font-semibold text-white">
            {avatarUrl ? <img src={avatarUrl} alt="" className="size-full object-cover" /> : getInitials(name)}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-xs font-semibold">{name.split(' ')[0]}</span>
            <span className="block text-[10px] text-zinc-500">{busy ? 'Reading…' : 'ID card'}</span>
          </span>
          {busy && <Loader2 className="ml-auto size-3.5 shrink-0 animate-spin text-brand" />}
        </motion.button>
      )}

      <AnimatePresence>{burst > 0 && !reduce && <Burst key={burst} />}</AnimatePresence>
    </div>
  );
}

const BURST_COLORS = ['#2B246D', '#10B981', '#F59E0B', '#F43F5E', '#06B6D4'];

/** A small spray of dots from the reader when the swipe succeeds. */
function Burst() {
  const dots = Array.from({ length: 16 }, (_, i) => {
    const a = (Math.PI * (0.55 + (i / 15) * 0.9));
    const d = 40 + (i % 4) * 18;
    return { x: Math.cos(a) * d, y: -Math.abs(Math.sin(a) * d) + (i % 3) * 6, c: BURST_COLORS[i % BURST_COLORS.length] };
  });
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-0 right-5 flex items-center">
      {dots.map((p, i) => (
        <motion.span
          key={i}
          className="absolute size-1.5 rounded-full"
          style={{ backgroundColor: p.c }}
          initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
          animate={{ x: p.x, y: p.y, opacity: 0, scale: 0.6 }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
        />
      ))}
    </span>
  );
}
