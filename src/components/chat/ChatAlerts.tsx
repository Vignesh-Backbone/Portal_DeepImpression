'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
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

/**
 * Pops up new chat messages wherever you are on Desk: a pop-up in the corner (with Open), a soft chime, and, when you
 * have allowed it and the Desk tab is in the background, a desktop notification. Muted chats and the chat you have open
 * stay quiet. Mounted once, in the header.
 */
export function ChatAlerts() {
  const { data } = useChatUnread();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const openRoom = pathname?.startsWith('/chat') ? sp.get('room') : null;
  const openRef = useRef(openRoom);
  openRef.current = openRoom;

  useEffect(() => {
    const latest = data?.latest;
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

    const go = (id: string) => router.push(`/chat?room=${id}`);
    for (const a of fresh.slice(0, 3)) {
      toast(a.title, {
        id: `chat-${a.roomId}`,
        description: body(a).slice(0, 140),
        duration: 8000,
        action: { label: 'Open', onClick: () => go(a.roomId) },
      });
      if (!visible && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification(a.title, { body: body(a).slice(0, 140), tag: `chat-${a.roomId}`, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png' });
          n.onclick = () => { window.focus(); go(a.roomId); n.close(); };
        } catch { /* some browsers only allow this from the service worker */ }
      }
    }
    if (fresh.length > 3) toast(`${fresh.length - 3} more chats have new messages`, { action: { label: 'Chat', onClick: () => router.push('/chat') } });
    chime();
    window.dispatchEvent(new Event('di-favicon-play'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.latest]);

  return null;
}
