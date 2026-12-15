'use client';

import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { CHAT_KINDS, EMAIL_KINDS } from '@/lib/notifyPrefs';
import { toast } from 'sonner';
import { SlackMyToggle } from '@/components/settings/SlackCard';
import { Toggle } from './shared';
import { AppAndAlertsCard } from '@/components/pwa/AppAndAlertsCard';

// ── Notifications tab ─────────────────────────────────────────────────────────

/** Everything always shows in the bell (and Slack when connected); these choose what ALSO comes by email. Saved for real. */
export function NotificationsTab() {
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);
  const [chat, setChat] = useState<Record<string, boolean> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/me/notify-prefs').then((r) => r.json()).then((j: { data?: { email: Record<string, boolean>; chat: Record<string, boolean> } }) => { setPrefs(j.data?.email ?? {}); setChat(j.data?.chat ?? {}); }).catch(() => { setPrefs({}); setChat({}); });
  }, []);

  async function handleSave() {
    if (!prefs || !chat) return;
    setSaving(true);
    try {
      const r = await fetch('/api/me/notify-prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: prefs, chat }) });
      if (!r.ok) throw new Error();
      toast.success('Saved.');
    } catch { toast.error('Could not save. Try again.'); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-6">
      <AppAndAlertsCard />
      <SlackMyToggle />
      <div>
        <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1">Chat messages</p>
        <p className="mb-3 text-xs text-gray-400 dark:text-violet-300/45">How you hear about a new chat message. To quiet one chat only, mute it inside that chat.</p>
        <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 divide-y divide-gray-50 dark:divide-violet-900/25">
          {CHAT_KINDS.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{item.label}</p>
                <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">{item.desc}</p>
              </div>
              {chat ? <Toggle checked={chat[item.key] !== false} onChange={(v) => setChat((p) => ({ ...(p ?? {}), [item.key]: v }))} /> : <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 dark:text-violet-300/55 uppercase tracking-wider mb-1">Email me too</p>
        <p className="mb-3 text-xs text-gray-400 dark:text-violet-300/45">Everything always shows in the bell. Choose which ones also come by email. Leave decisions, payslips and password emails always come.</p>
        <div className="bg-white dark:bg-surface-dark-3 rounded-xl border border-gray-200 dark:border-violet-900/40 divide-y divide-gray-50 dark:divide-violet-900/25">
          {EMAIL_KINDS.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4 px-5 py-4">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">{item.label}</p>
                <p className="text-xs text-gray-400 dark:text-violet-300/45 mt-0.5">{item.desc}</p>
              </div>
              {prefs ? <Toggle checked={prefs[item.key] !== false} onChange={(v) => setPrefs((p) => ({ ...(p ?? {}), [item.key]: v }))} /> : <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
            </div>
          ))}
        </div>
      </div>
      <button onClick={handleSave} disabled={saving || !prefs} className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-brand text-white rounded-lg hover:bg-brand-hover disabled:opacity-60 transition-colors duration-150 active:scale-[0.98]">
        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Preferences
      </button>
    </div>
  );
}
