'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** The brand confirms what it can supply and when. Backbone then books the appointment. */
export function ConfirmStock({ id, as, lines }: { id: string; as: string | null; lines: { sku: string; name: string | null; qty: number }[] }) {
  const router = useRouter();
  const [q, setQ] = useState<Record<string, string>>(Object.fromEntries(lines.map((l) => [l.sku, String(l.qty)])));
  const [by, setBy] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/client/retail/${id}${as ? `?as=${as}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: lines.map((l) => ({ sku: l.sku, qty: Math.max(0, Math.floor(Number(q[l.sku]) || 0)) })), deliverBy: by || null, note: note || null }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(j.error ?? 'Could not send. Try again.'); return; }
    router.refresh();
  };
  const box = 'rounded-lg border border-gray-300 px-2 py-1.5 text-sm';
  return (
    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
      <p className="text-sm font-semibold text-gray-900">Confirm the stock you can supply</p>
      <div className="mt-2 space-y-2">
        {lines.map((l) => <label key={l.sku} className="flex items-center gap-3 text-sm"><span className="flex-1">{l.sku} {l.name ? `· ${l.name}` : ''} (ordered {l.qty})</span><input type="number" min={0} max={l.qty} className={`${box} w-24`} value={q[l.sku]} onChange={(e) => setQ({ ...q, [l.sku]: e.target.value })} /></label>)}
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">Ready by <input type="date" className={box} value={by} onChange={(e) => setBy(e.target.value)} /></label>
          <input className={`${box} flex-1`} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      {msg && <p className="mt-2 text-sm text-red-700">{msg}</p>}
      <button disabled={busy} onClick={send} className="mt-3 rounded-lg bg-[#2B246D] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Sending…' : 'Confirm stock'}</button>
    </div>
  );
}
