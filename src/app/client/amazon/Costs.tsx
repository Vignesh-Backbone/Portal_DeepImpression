'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export interface CostRow { sku: string; name: string | null; asin: string | null; units: number; sales: string; net: string; cost: number | null; profit: string; margin: string }

/**
 * The product table of the profit view, with one box per product for what a unit costs you. Saving stores the costs in
 * Desk only; nothing is sent to Amazon.
 */
export function Costs({ account, as, currency, rows }: { account: string; as: string | null; currency: string; rows: CostRow[] }) {
  const router = useRouter();
  const start = Object.fromEntries(rows.map((r) => [r.sku, r.cost == null ? '' : String(r.cost)]));
  const [v, setV] = useState<Record<string, string>>(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = rows.filter((r) => (v[r.sku] ?? '').trim() !== start[r.sku]);
  const save = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/client/amazon/costs${as ? `?as=${encodeURIComponent(as)}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ account, costs: changed.map((r) => ({ sku: r.sku, cost: v[r.sku].trim() || null })) }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: j.error ?? 'Could not save. Try again.' }); return; }
    setMsg({ ok: true, text: 'Saved. The profit above now uses these costs.' });
    router.refresh();
  };
  const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-gray-500', td = 'px-3 py-2.5 align-top text-sm text-gray-800', num = 'text-right tabular-nums';
  return (
    <>
      <div className="mt-3 overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full min-w-[900px]">
          <thead><tr>{['Product', 'Units sold', 'Product sales', 'Left after Amazon', `Your cost per unit (${currency})`, 'Profit', 'Profit % of sales'].map((h, i) => <th key={h} className={`${th} ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.sku} className="border-t border-gray-100">
              <td className={td}><span className="line-clamp-2 max-w-md text-gray-900">{r.name ?? r.sku}</span><span className="block text-xs text-gray-500">{[r.asin, r.sku].filter(Boolean).join(' · ')}</span></td>
              <td className={`${td} ${num}`}>{r.units.toLocaleString('en-IN')}</td><td className={`${td} ${num}`}>{r.sales}</td><td className={`${td} ${num}`}>{r.net}</td>
              <td className={`${td} text-right`}><input inputMode="decimal" aria-label={`Cost per unit of ${r.name ?? r.sku}`} placeholder="Add cost" value={v[r.sku] ?? ''} onChange={(e) => { setV({ ...v, [r.sku]: e.target.value }); setMsg(null); }} className={`w-28 rounded-lg border px-2 py-1.5 text-right text-sm tabular-nums ${(v[r.sku] ?? '').trim() ? 'border-gray-300' : 'border-amber-400 bg-amber-50/50'}`} /></td>
              <td className={`${td} ${num}`}>{r.profit || <span className="text-gray-400">Needs cost</span>}</td><td className={`${td} ${num}`}>{r.margin}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !changed.length} onClick={save} className="rounded-lg bg-[#2B246D] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : changed.length ? `Save ${changed.length} cost${changed.length === 1 ? '' : 's'}` : 'Save costs'}</button>
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
        <p className="text-xs text-gray-500">What one unit costs you to make or buy, before tax. Saved in Backbone only; nothing changes on Amazon.</p>
      </div>
    </>
  );
}
