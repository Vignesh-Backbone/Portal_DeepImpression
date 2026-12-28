'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** One box a month for the costs that are not on Amazon's statements. Saved in Desk only; nothing is sent to Amazon. */
export function Expenses({ account, as, currency, months }: { account: string; as: string | null; currency: string; months: { month: string; label: string; amount: number; note: string }[] }) {
  const router = useRouter();
  const start = Object.fromEntries(months.map((m) => [m.month, { amount: m.amount ? String(m.amount) : '', note: m.note }]));
  const [v, setV] = useState(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = months.filter((m) => v[m.month].amount.trim() !== start[m.month].amount || v[m.month].note.trim() !== start[m.month].note);
  const set = (month: string, part: Partial<{ amount: string; note: string }>) => { setV({ ...v, [month]: { ...v[month], ...part } }); setMsg(null); };
  const save = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/client/amazon/expenses${as ? `?as=${encodeURIComponent(as)}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, expenses: changed.map((m) => ({ month: m.month, amount: v[m.month].amount.trim() || null, note: v[m.month].note.trim() || null })) }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: j.error ?? 'Could not save. Try again.' }); return; }
    setMsg({ ok: true, text: 'Saved. The profit above now includes these expenses.' });
    router.refresh();
  };
  const box = 'rounded-lg border border-gray-300 px-2 py-1.5 text-sm';
  return (
    <div className="mt-6">
      <h2 className="text-sm font-semibold text-gray-900">Other expenses by month</h2>
      <p className="mt-1 text-xs text-gray-500">Costs that are not on Amazon&apos;s statements, such as salaries, packing material, freight to Amazon or agency fees. One total a month, before tax. Saved in Backbone only; nothing changes on Amazon.</p>
      <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
        {months.map((m) => (
          <div key={m.month}>
            <p className="text-xs font-medium text-gray-700">{m.label}</p>
            <div className="mt-1 flex gap-2">
              <input inputMode="decimal" aria-label={`Other expenses for ${m.label} in ${currency}`} placeholder={`Amount (${currency})`} value={v[m.month].amount} onChange={(e) => set(m.month, { amount: e.target.value })} className={`${box} w-32 text-right tabular-nums`} />
              <input aria-label={`What the ${m.label} expenses were`} placeholder="What it was (optional)" maxLength={200} value={v[m.month].note} onChange={(e) => set(m.month, { note: e.target.value })} className={`${box} min-w-0 flex-1`} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !changed.length} onClick={save} className="rounded-lg bg-[#2B246D] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save expenses'}</button>
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
