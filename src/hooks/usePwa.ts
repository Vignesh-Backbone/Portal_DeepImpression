'use client';

import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// The browser fires this once, often before React mounts, so keep it at module level.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e as BeforeInstallPromptEvent; listeners.forEach((l) => l()); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; listeners.forEach((l) => l()); });
}

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/** Install-as-app and phone/desktop alerts for this browser. */
export function usePwa() {
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [server, setServer] = useState<{ available: boolean; publicKey: string | null; devices: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setCanInstall(!!deferredPrompt);
    sync(); listeners.add(sync);
    setInstalled(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
    setIsIos(/iPhone|iPad|iPod/.test(navigator.userAgent));
    const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setSupported(ok);
    setPermission(ok ? Notification.permission : 'unsupported');
    if (ok) {
      navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((s) => setSubscribed(!!s)).catch(() => {});
    }
    fetch('/api/me/push').then((r) => (r.ok ? r.json() : null)).then((j) => j && setServer(j.data)).catch(() => {});
    return () => { listeners.delete(sync); };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => null);
    deferredPrompt = null; setCanInstall(false);
  }, []);

  const enableAlerts = useCallback(async () => {
    setMessage(null);
    if (!server?.available || !server.publicKey) { setMessage('Phone alerts are not switched on for the portal yet. Ask the admin.'); return; }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') { setMessage('Alerts are blocked for this site. Allow notifications in the browser settings, then try again.'); return; }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(server.publicKey) });
      const res = await fetch('/api/me/push?test=1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not turn alerts on');
      setSubscribed(true);
      setServer((s) => (s ? { ...s, devices: s.devices + 1 } : s));
      setMessage('Alerts are on for this device. A test alert is on its way.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally { setBusy(false); }
  }, [server]);

  const disableAlerts = useCallback(async () => {
    setBusy(true); setMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/me/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setServer((s) => (s ? { ...s, devices: Math.max(0, s.devices - 1) } : s));
      setMessage('Alerts are off for this device.');
    } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }, []);

  return { canInstall, installed, isIos, supported, permission, subscribed, server, busy, message, install, enableAlerts, disableAlerts };
}
