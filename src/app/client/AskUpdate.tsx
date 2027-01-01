'use client';

import { useState } from 'react';

/**
 * "Ask for an update": the client writes a line, and it goes to its Backbone account manager as a task due the same
 * working day. Hidden in a staff preview (staff cannot ask on a brand's behalf).
 */
export function AskUpdate({ about, preview }: { about: string; preview: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (preview) return null;
  const send = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch('/api/client/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, about }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: j.error ?? 'Could not send it. Please try again.' }); return; }
    setText(''); setOpen(false);
    setMsg({ ok: true, text: j.data?.again ? 'Your team already has this question and will reply.' : `Sent to ${j.data?.lead ?? 'your account manager'}. You will hear back by the end of the working day.` });
  };
  return (
    <div className="mt-3">
      {!open && <button type="button" onClick={() => { setOpen(true); setMsg(null); }} className="rounded-lg border border-[#2B246D] px-3 py-1.5 text-sm font-medium text-[#2B246D] hover:bg-[#2B246D]/5">Ask for an update</button>}
      {open && (
        <div className="max-w-xl rounded-xl border border-gray-200 bg-white p-4">
          <label htmlFor="ask-update" className="text-sm font-medium text-gray-900">What would you like an update on?</label>
          <textarea id="ask-update" rows={3} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: when will the new A+ pages go live?" className="mt-2 w-full rounded-lg border border-gray-300 p-2 text-sm text-gray-900 focus:border-[#2B246D] focus:outline-none" />
          <div className="mt-2 flex items-center gap-2">
            <button type="button" disabled={busy || text.trim().length < 5} onClick={send} className="rounded-lg bg-[#2B246D] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send to my team'}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="px-2 py-1.5 text-sm text-gray-600 hover:text-gray-900">Cancel</button>
          </div>
        </div>
      )}
      {msg && <p role="status" className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
    </div>
  );
}
