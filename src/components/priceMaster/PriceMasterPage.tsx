'use client';

/**
 * Prices, costs and P&L (Vineeth, 1 Jan 2027): one master for every brand with each platform's SKUs, the platform's
 * code, MRP, selling price, GST, platform fees or margin and COGS. The KAM or the brand sets the prices at the start of
 * the month. From it: profit per unit, break-even ACoS, and the month's P&L per SKU from units sold and ads spent.
 * The same screen serves the team (/price-master) and a client (/client/prices): only the address it reads differs.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KIND_LABEL, PRICE_HEAD, pnlSheet, priceSheet, readPriceSheet, unitOf, type Field, type PriceRow } from '@/lib/skuMaster';
import type { PriceBrand, PriceMaster } from '@/lib/skuMasterServer';

const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', GBP: '£', AED: 'AED ' };
const money = (v: number | null | undefined, cur: string) => (v == null ? '—' : `${v < 0 ? '−' : ''}${SYMBOL[cur] ?? ''}${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const card = 'rounded-xl border border-gray-200 bg-white p-4', th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 whitespace-nowrap', td = 'px-3 py-2 text-sm text-gray-800 align-top';
const btn = 'rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50', primary = 'rounded-lg bg-[#2B246D] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#221C57] disabled:opacity-50';
const input = 'w-20 rounded-md border border-gray-300 bg-white px-2 py-1 text-right text-sm tabular-nums text-gray-900 placeholder:text-gray-400';
const COLS: { f: Field; label: string }[] = [{ f: 'mrp', label: 'MRP' }, { f: 'price', label: 'Selling price' }, { f: 'gstPct', label: 'GST %' }, { f: 'feePct', label: 'Fees %' }, { f: 'marginPct', label: 'Margin %' }, { f: 'cogs', label: 'COGS' }];

async function xlsx(name: string, sheets: { name: string; rows: (string | number | null)[][] }[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name.slice(0, 31));
  const file = new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const HOW = (month: string) => [
  [`These figures apply from ${monthLabel(month)} until you upload a change. Upload the file again at the start of each month with the new selling prices; change COGS only when it changes.`],
  ['Do not change Brand, Platform or SKU: rows are matched by them. Fill columns D to L. Columns M to O are worked out and are not read back.'],
  ['Code: the platform\'s own code for the product: ASIN on Amazon, FSN on Flipkart, and so on.'],
  ['Selling price: what the customer pays, with tax. GST %: the product\'s GST rate.'],
  ['Platform fees % (marketplace: Amazon seller, Flipkart, Meesho ...): commission, closing, shipping and other platform fees together, as a % of the selling price. For Amazon seller accounts Desk fills this from Amazon\'s payout statements; change it only if you know better.'],
  ['Platform margin % (PO based: Amazon Vendor, Blinkit, BigBasket, Instamart ...): the margin the platform keeps, as a % of the selling price. You bill the platform the rest.'],
  ['COGS per unit: what one unit costs you to make or buy, before tax.'],
  ['Profit per unit before ads = selling price, less the platform\'s fees or margin, less GST, less COGS. Break-even ACoS = that profit as a % of the selling price: ads running above it lose money on the sale.'],
];

export function PriceMasterPage({ api, title = 'Prices, costs and P&L', forClient = false }: { api: string; title?: string; forClient?: boolean }) {
  const [data, setData] = useState<PriceMaster | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [tab, setTab] = useState<'master' | 'pnl'>('master');
  const [edits, setEdits] = useState<Record<string, Partial<Record<Field, string>>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const url = useCallback((m: string | null) => `${api}${api.includes('?') ? '&' : '?'}${m ? `month=${m}` : ''}`, [api]);

  const load = useCallback(async (m: string | null) => {
    setErr(null);
    try {
      const res = await fetch(url(m));
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not load.');
      setData(j.data); setEdits({});
    } catch (e) { setErr((e as Error).message); }
  }, [url]);
  useEffect(() => { load(month); }, [load, month]);

  const brand: PriceBrand | undefined = data?.brands.find((b) => b.slug === slug) ?? data?.brands[0];
  const months = useMemo(() => {
    if (!data) return [];
    const out: string[] = [], d = new Date(`${data.thisMonth}-01T00:00:00Z`);
    for (let i = 0; i < 6; i++) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); }
    return out;
  }, [data]);

  const key = (r: PriceRow) => `${r.brand}|${r.platform}|${r.sku}`;
  const shown = (r: PriceBrand['rows'][number], f: Field) => edits[key(r)]?.[f] ?? (r[f] == null ? '' : String(r[f]));
  /** The row with what has been typed: a box left empty is "not known". Null when a box holds something that is not a number. */
  const typed = (r: PriceBrand['rows'][number]): PriceRow | null => {
    const out: PriceRow = { brand: r.brand, platform: r.platform, sku: r.sku, code: r.code, product: r.product, mrp: r.mrp, price: r.price, gstPct: r.gstPct, feePct: r.feePct, marginPct: r.marginPct, cogs: r.cogs };
    for (const [f, v] of Object.entries(edits[key(r)] ?? {}) as [Field, string][]) {
      const n = v.trim() === '' ? null : Number(v.replace(/[,%]/g, ''));
      if (n != null && (!Number.isFinite(n) || n < 0)) return null;
      out[f] = n;
    }
    return out;
  };
  const changed = brand ? brand.rows.filter((r) => Object.entries(edits[key(r)] ?? {}).some(([f, v]) => v.trim() !== (r[f as Field] == null ? '' : String(r[f as Field])))) : [];

  const send = async (rows: PriceRow[], skippedInFile = 0) => {
    if (!data) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(url(null), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ month: data.month, rows }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save.');
      const skipped = skippedInFile + (j.data?.skipped ?? 0);
      setMsg({ ok: true, text: `${j.data?.saved ?? 0} SKUs saved from ${monthLabel(data.month)} on.${skipped ? ` ${skipped} rows skipped (a figure that is not a number, a missing SKU, or a brand that is not yours).` : ''}` });
      await load(data.month);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  };
  const saveTyped = () => {
    const rows = changed.map(typed);
    if (rows.some((r) => !r)) { setMsg({ ok: false, text: 'One of the boxes holds something that is not a number.' }); return; }
    send(rows as PriceRow[]);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }), sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      if (String(sheet[0]?.[7] ?? '') !== PRICE_HEAD[7]) throw new Error('This is not the price and cost master. Download it from this page, fill it and upload that file.');
      const { rows, skipped } = readPriceSheet(sheet);
      if (!rows.length) throw new Error('No rows could be read from the file.');
      await send(rows, skipped);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    if (upload.current) upload.current.value = '';
  };

  if (err) return <p className={`${card} m-6 text-sm text-red-700`}>{err}</p>;
  if (!data) return <p className="p-8 text-sm text-gray-500">Reading the sales of every SKU…</p>;
  if (!brand) return <p className={`${card} m-6 text-sm text-gray-700`}>No brand with sales figures yet.</p>;
  const cur = brand.currency, t = brand.total, platforms = [...new Set(brand.rows.map((r) => r.platform))];
  const need = brand.rows.filter((r) => r.units > 0 && unitOf(r).missing.length).length;

  return (
    <div className={forClient ? 'space-y-4' : 'space-y-4 p-4 md:p-6'}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className={forClient ? 'text-2xl font-semibold text-[#2B246D]' : 'text-xl font-semibold text-gray-900'}>{title}</h1>
          <p className="mt-1 text-sm text-gray-500">Set each SKU&apos;s selling price at the start of the month, and its cost when it changes. Profit and break-even ACoS follow from them.</p>
        </div>
        {data.brands.length > 1 && <label className="text-xs text-gray-500">Brand<select value={brand.slug} onChange={(e) => { setSlug(e.target.value); setEdits({}); setMsg(null); }} className="mt-1 block rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900">{data.brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}</option>)}</select></label>}
        <label className="text-xs text-gray-500">Month<select value={data.month} onChange={(e) => { setMonth(e.target.value); setMsg(null); }} className="mt-1 block rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
      </div>

      <div className={`${card} flex flex-wrap items-center gap-2`}>
        <button type="button" className={btn} onClick={() => xlsx(`Price and cost master ${data.month}.xlsx`, [{ name: 'Price and cost master', rows: priceSheet(data.brands.flatMap((b) => b.rows)) }, { name: 'How to fill', rows: HOW(data.month) }])}>Download the master{data.brands.length > 1 ? ' (all brands)' : ''}</button>
        <button type="button" className={btn} disabled={busy} onClick={() => upload.current?.click()}>{busy ? 'Saving…' : 'Upload the filled master'}</button>
        <input ref={upload} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        <button type="button" className={btn} onClick={() => xlsx(`P&L by SKU ${brand.slug} ${data.month}.xlsx`, [{ name: 'P&L by SKU', rows: pnlSheet(brand.pnl) }])}>Download this P&amp;L</button>
        <p className="text-xs text-gray-500">An upload applies from {monthLabel(data.month)} on; earlier months keep their figures.</p>
        {msg && <p role="status" className={`w-full text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>}
      </div>

      <div className="flex gap-1 border-b border-gray-200">
        {([['master', 'Prices and costs'], ['pnl', `P&L for ${monthLabel(data.month)}`]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-[#2B246D] font-medium text-[#2B246D]' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>))}
      </div>

      {tab === 'master' && <>
        {need > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{need} SKU{need > 1 ? 's' : ''} sold this month and still need a figure before their profit can be told.</p>}
        {platforms.map((p) => {
          const rows = brand.rows.filter((r) => r.platform === p), vendor = rows[0].kind === 'VENDOR';
          return (
            <div key={p} className={`${card} overflow-x-auto p-0`}>
              <p className="px-4 pt-3 text-sm font-semibold text-gray-900">{p} <span className="font-normal text-gray-500">· {KIND_LABEL[rows[0].kind]} · {rows.length} SKUs</span></p>
              <table className="mt-2 w-full min-w-[980px]">
                <thead><tr><th className={th}>SKU</th>{COLS.filter((c) => c.f !== (vendor ? 'feePct' : 'marginPct')).map((c) => <th key={c.f} className={`${th} text-right`}>{c.label}</th>)}<th className={`${th} text-right`}>Profit a unit</th><th className={`${th} text-right`}>Break-even ACoS</th><th className={`${th} text-right`}>Units</th></tr></thead>
                <tbody>{rows.map((r) => {
                  const now = typed(r), u = now ? unitOf(now) : null;
                  return (
                    <tr key={r.sku} className="border-t border-gray-100">
                      <td className={td}><span className="line-clamp-2 max-w-xs text-gray-900">{r.product ?? r.sku}</span><span className="block text-xs text-gray-500">{[r.code, r.code === r.sku ? null : r.sku].filter(Boolean).join(' · ')}</span></td>
                      {COLS.filter((c) => c.f !== (vendor ? 'feePct' : 'marginPct')).map((c) => (
                        <td key={c.f} className={`${td} text-right`}>
                          <input inputMode="decimal" aria-label={`${c.label} of ${r.product ?? r.sku}`} placeholder="Add" value={shown(r, c.f)} onChange={(e) => { setEdits({ ...edits, [key(r)]: { ...edits[key(r)], [c.f]: e.target.value } }); setMsg(null); }} className={input} />
                          {r.fromDesk.includes(c.f) && edits[key(r)]?.[c.f] == null && <span className="block text-[11px] text-gray-400">from Amazon</span>}
                        </td>))}
                      <td className={`${td} text-right tabular-nums`}>{u?.profit == null ? <span className="text-xs text-amber-700">Needs {u?.missing.join(', ') ?? 'a number'}</span> : <span className={u.profit < 0 ? 'text-red-700' : ''}>{money(u.profit, cur)}</span>}</td>
                      <td className={`${td} text-right tabular-nums`}>{u?.breakEven == null ? '—' : u.breakEven <= 0 ? <span className="text-red-700">No room for ads</span> : pct(u.breakEven)}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.units.toLocaleString('en-IN')}</td>
                    </tr>);
                })}</tbody>
              </table>
            </div>);
        })}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primary} disabled={busy || !changed.length} onClick={saveTyped}>{busy ? 'Saving…' : changed.length ? `Save ${changed.length} SKU${changed.length > 1 ? 's' : ''} from ${monthLabel(data.month)}` : 'Nothing to save'}</button>
          <p className="text-xs text-gray-500">Saved in Backbone only; nothing changes on any platform. &quot;From Amazon&quot; figures are read from Amazon&apos;s listings and payout statements and are used until you type your own.</p>
        </div>
      </>}

      {tab === 'pnl' && <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {[['Sales at selling price', money(t.sales, cur), `${t.units.toLocaleString('en-IN')} units`], ['Platform fees and margin', money(t.platformCut, cur), `GST ${money(t.tax, cur)}`], ['COGS', money(t.cogs, cur), ''], ['Ads spend', money(t.adSpend, cur), t.adSales > 0 ? `ACoS ${pct(t.adSpend / t.adSales)}` : ''], ['Profit', t.profit == null ? 'Needs figures' : money(t.profit, cur), t.open ? `${t.open} SKU${t.open > 1 ? 's' : ''} still to fill` : t.sales > 0 && t.profit != null ? `${pct(t.profit / t.sales)} of sales` : '']].map(([label, value, sub]) => (
            <div key={label} className={card}><p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{value}</p><p className="text-xs text-gray-500">{sub}</p></div>))}
        </div>
        <div className={`${card} overflow-x-auto p-0`}>
          <table className="w-full min-w-[1100px]">
            <thead><tr><th className={th}>SKU</th>{['Units', 'Sales', 'Fees / margin', 'GST', 'COGS', 'Ads spend', 'Profit', 'ACoS', 'Break-even ACoS'].map((h) => <th key={h} className={`${th} text-right`}>{h}</th>)}</tr></thead>
            <tbody>{brand.pnl.map((l) => (
              <tr key={`${l.platform}|${l.sku}`} className="border-t border-gray-100">
                <td className={td}><span className="line-clamp-2 max-w-xs text-gray-900">{l.product || l.sku}</span><span className="block text-xs text-gray-500">{[l.platform, l.code, l.code === l.sku ? null : l.sku].filter(Boolean).join(' · ')}</span></td>
                <td className={`${td} text-right tabular-nums`}>{l.units.toLocaleString('en-IN')}</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.sales, cur)}</td><td className={`${td} text-right tabular-nums`}>{money(l.platformCut, cur)}</td><td className={`${td} text-right tabular-nums`}>{money(l.tax, cur)}</td><td className={`${td} text-right tabular-nums`}>{money(l.cogs, cur)}</td>
                <td className={`${td} text-right tabular-nums`}>{money(l.adSpend, cur)}</td>
                <td className={`${td} text-right tabular-nums`}>{l.profit == null ? <span className="text-xs text-amber-700">Needs {l.unit.missing.join(', ')}</span> : <span className={l.profit < 0 ? 'text-red-700' : ''}>{money(l.profit, cur)}</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{l.adSpend > 0 ? (l.acos == null ? 'No ad sales' : <span className={l.over ? 'font-medium text-red-700' : 'text-emerald-700'}>{pct(l.acos)}</span>) : '—'}</td>
                <td className={`${td} text-right tabular-nums`}>{l.unit.breakEven == null ? '—' : l.unit.breakEven <= 0 ? 'No room' : pct(l.unit.breakEven)}</td>
              </tr>))}
              {!brand.pnl.length && <tr><td className={`${td} text-gray-500`} colSpan={10}>No sales or ads in {monthLabel(data.month)} yet{brand.lastDate ? ` (figures are in up to ${brand.lastDate})` : ''}.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500">Sales are the units sold at the selling price set above. ACoS in red is above the SKU&apos;s break-even: the ads cost more than the sale leaves. Ads that name no product are counted as a loss of their spend.</p>
      </>}
    </div>
  );
}
