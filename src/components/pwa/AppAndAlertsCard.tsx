'use client';

import { BellRing, Download, Loader2, Smartphone, Share } from 'lucide-react';
import { usePwa } from '@/hooks/usePwa';

/** Settings card: install the portal as an app, and turn phone/desktop alerts on or off for this device. */
export function AppAndAlertsCard() {
  const p = usePwa();

  return (
    <div className="rounded-2xl border border-black/10 bg-white p-5 dark:border-white/10 dark:bg-surface-dark-3">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white"><Smartphone className="size-5" /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">The portal as an app, with alerts</h3>
          <p className="mt-0.5 text-xs text-zinc-500">Install it on your phone or computer and get a buzz for new tasks, approvals and messages, even when the portal is closed.</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {/* Install */}
        <div className="rounded-xl border border-black/10 p-4 dark:border-white/10">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">Install</p>
          {p.installed ? (
            <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">You're using the installed app.</p>
          ) : p.canInstall ? (
            <button onClick={p.install} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-hover"><Download className="size-4" /> Install the app</button>
          ) : p.isIos ? (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">In Safari, tap <Share className="inline size-4 align-text-bottom" /> Share, then <b>Add to Home Screen</b>. Open it from there to turn on alerts.</p>
          ) : (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">Use the install icon in the address bar (Chrome or Edge), or the browser menu → <b>Install app</b> / <b>Add to Home screen</b>.</p>
          )}
        </div>

        {/* Alerts */}
        <div className="rounded-xl border border-black/10 p-4 dark:border-white/10">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">Alerts on this device</p>
          {!p.supported ? (
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">{p.isIos ? 'On iPhone, add the portal to your Home Screen first, then open it from there.' : "This browser can't show alerts."}</p>
          ) : p.subscribed ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-600 dark:text-emerald-400"><BellRing className="size-4" /> On</span>
              <button onClick={p.disableAlerts} disabled={p.busy} className="rounded-lg border border-black/10 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-white/10 dark:hover:bg-white/5">Turn off</button>
            </div>
          ) : (
            <button onClick={p.enableAlerts} disabled={p.busy || p.server === null} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50">
              {p.busy ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />} Turn on alerts
            </button>
          )}
          {p.server && p.server.devices > 0 && <p className="mt-2 text-xs text-zinc-500">Alerts are on for {p.server.devices} device{p.server.devices === 1 ? '' : 's'} of yours.</p>}
          {p.server && !p.server.available && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">Not switched on for the portal yet (the admin needs to add the alert keys).</p>}
        </div>
      </div>
      {p.message && <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-300">{p.message}</p>}
    </div>
  );
}
