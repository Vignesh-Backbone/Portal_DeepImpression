'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useChatUnread } from '@/hooks/useChat';
import { chatAlertsToShow, type ChatAlert } from '@/lib/chat';

const SEEN_KEY = 'desk-chat-alerted';
/** Messages already waiting when Desk opens do not pop up; only those newer than this do. */
const FRESH_MS = 5 * 60_000;

function readSeen(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
function saveSeen(seen: Record<string, string>) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* private mode */ }
}

/** A short soft chime, made in the browser (no sound file). Browsers allow it only after the page has been clicked once. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(880, ctx.currentTime); o.frequency.setValueAtTime(1320, ctx.currentTime + 0.09);
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.32);
    o.onended = () => { void ctx.close(); };
  } catch { /* no sound */ }
}

const body = (a: ChatAlert) => (a.kind === 'GROUP' ? `${a.author.split(' ')[0]}: ${a.text}` : a.text);

/** This browser already gets the alert from the server (even with Desk closed), so the page need not send its own. */
async function hasPush(): Promise<boolean> {
  try { return !!(await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription()); } catch { return false; }
}

const SHOW_MS = 10_000;

/**
 * The chat icon in the header: the unread count, and a pop-up under it when a message comes in, wherever you are on
 * Desk. Also a soft chime, and a desktop notification while the Desk tab is in the background. Each person chooses
 * which of these they get (Settings → Notifications). Muted chats and the chat you have open stay quiet.
 */
export function ChatButton() {
  const { data } = useChatUnread();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const onChat = !!pathname?.startsWith('/chat');
  const openRoom = onChat ? sp.get('room') : null;
  const openRef = useRef(openRoom);
  openRef.current = openRoom;
  const [pops, setPops] = useState<ChatAlert[]>([]);
  const [hover, setHover] = useState(false);
  const n = data?.total ?? 0;

  useEffect(() => {
    const latest = data?.latest, prefs = data?.prefs;
    if (!latest) return;
    const seen = readSeen();
    const now = Date.now();
    const visible = document.visibilityState === 'visible';
    // A chat this browser has alerted for before pops on every newer message; one it has never seen pops only if the
    // message is recent, so opening Desk after a weekend does not unload a pile of pop-ups.
    const fresh = chatAlertsToShow(latest, seen, visible ? openRef.current : null)
      .filter((a) => seen[a.roomId] || now - Date.parse(a.at) < FRESH_MS);
    // Remember everything current, so nothing pops twice (also across tabs).
    saveSeen({ ...seen, ...Object.fromEntries(latest.map((a) => [a.roomId, a.at])) });
    if (!fresh.length) return;

    if (prefs?.popup !== false) setPops((was) => [...fresh, ...was.filter((w) => !fresh.some((f) => f.roomId === w.roomId))].slice(0, 3));
    if (prefs?.sound !== false) chime();
    if (prefs?.device !== false && !visible && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void hasPush().then((pushed) => {
        if (pushed) return;
        for (const a of fresh.slice(0, 3)) {
          try {
            const note = new Notification(a.title, { body: body(a).slice(0, 140), tag: `chat-${a.roomId}`, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' });
            note.onclick = () => { window.focus(); router.push(`/chat?room=${a.roomId}`); note.close(); };
          } catch { /* some browsers only allow this from the service worker */ }
        }
      });
    }
    window.dispatchEvent(new Event('di-favicon-play'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.latest]);

  // Goes away on its own, but not while it is being read or the tab is in the background.
  useEffect(() => {
    if (!pops.length || hover) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { clearTimeout(t); if (document.visibilityState === 'visible') t = setTimeout(() => setPops([]), SHOW_MS); };
    arm();
    document.addEventListener('visibilitychange', arm);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', arm); };
  }, [pops, hover]);

  const shown = pops.filter((p) => p.roomId !== openRoom);

  return (
    <div className="relative mr-1">
      <Link
        href="/chat"
        onClick={() => setPops([])}
        aria-label={n ? `Chat, ${n} unread` : 'Chat'}
        title={n ? `${n} unread chat message${n === 1 ? '' : 's'}` : 'Chat'}
        className={cn(
          'relative inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150',
          onChat ? 'bg-brand/10 text-brand' : 'text-zinc-600 hover:bg-black/5 hover:text-brand dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white',
        )}
      >
        <MessageCircle className="size-[18px]" />
        {n > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white tabular-nums">{n > 99 ? '99+' : n}</span>}
      </Link>
      {shown.length > 0 && (
        <div role="status" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} className="absolute -right-16 top-full z-50 mt-2.5 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-black/10 bg-white p-2 shadow-xl dark:border-white/10 dark:bg-surface-dark-3 sm:-right-4">
          <span aria-hidden className="absolute -top-1.5 right-[74px] size-3 rotate-45 border-l border-t border-black/10 bg-white dark:border-white/10 dark:bg-surface-dark-3 sm:right-[26px]" />
          {shown.map((a) => (
            <Link key={a.roomId} href={`/chat?room=${a.roomId}`} onClick={() => setPops((was) => was.filter((w) => w.roomId !== a.roomId))} className="block rounded-xl px-3 py-2 hover:bg-black/5 dark:hover:bg-white/5">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900 dark:text-white">{a.title}</span>
                {a.unread > 1 && <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-semibold leading-4 text-white">{a.unread}</span>}
              </span>
              <span className="mt-0.5 line-clamp-2 text-sm text-gray-600 dark:text-violet-200/70">{body(a)}</span>
            </Link>
          ))}
          <div className="mt-1 flex items-center justify-between border-t border-black/5 px-3 pb-0.5 pt-2 text-xs dark:border-white/10">
            <Link href="/settings?tab=notifications" onClick={() => setPops([])} className="text-gray-500 hover:text-brand dark:text-violet-300/60">Alert settings</Link>
            <button type="button" onClick={() => setPops([])} className="text-gray-500 hover:text-brand dark:text-violet-300/60">Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
