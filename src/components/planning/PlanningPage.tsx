'use client';

/**
 * Planning (Vineeth, 27 Dec 2026): for each brand, next month's SKU-wise sales and ads targets drafted from the last two
 * months, the stock and PO working for Monday, Wednesday and Thursday, and how each SKU is fulfilled (FBA or PO based).
 * The plan and the working go to the brand by approval link; an approved plan is the KAM's target for the month.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Download, Loader2, MessageCircle, Send, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errBody } from '@/lib/errBody';
import { card, th, td, muted, h2, btn, primary, field, Chip, money, int, dayText, type Tone } from '@/components/brands/ui';
import { CreateModal, approvalWaLink, approvalWaText, type ApprovalPreset } from '@/components/clients/ClientApprovals';
import { monthLabel } from '@/lib/budgets/adBudgets';
import { ACTION_LABEL, MODELS, MODEL_LABEL, RULES, draftPlan, masterRows, planRows, readMaster, skuKey, stockRows, stockSummary, stockToDo, totalsOf, type Model, type StockAction, type TargetLine } from '@/lib/planning';
import type { Planning, PlanningBrand } from '@/lib/planningServer';

type Tab = 'plan' | 'stock' | 'setup';
const TABS: { key: Tab; label: string }[] = [{ key: 'plan', label: 'Monthly plan' }, { key: 'stock', label: 'Stock and PO' }, { key: 'setup', label: 'SKU setup' }];
const STATUS: Record<string, { label: string; t: Tone }> = {
  DRAFT: { label: 'Draft, not sent', t: 'plain' }, SENT: { label: 'Waiting for the brand', t: 'warn' }, APPROVED: { label: 'Approved by the brand', t: 'good' },
  CHANGES: { label: 'Brand asked for changes', t: 'warn' }, REJECTED: { label: 'Rejected by the brand', t: 'bad' },
};
const ACTION_TONE: Record<StockAction, Tone> = { RAISE_PO: 'bad', SEND_FBA: 'bad', ENOUGH: 'good', NO_STOCK_FIGURE: 'warn', NO_SALES: 'plain', SET_TYPE: 'warn', SELLER_FULFILLED: 'plain' };

async function xlsxFile(name: string, sheets: { name: string; rows: (string | number | null)[][] }[]): Promise<File> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s.rows), s.name.slice(0, 31));
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function save(file: File) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function put(url: string, body: unknown) {
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await errBody(res)).error || 'Could not save');
  return (await res.json()).data;
}

export function PlanningPage() {
  const qc = useQueryClient();
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['planning'], staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch('/api/planning');
      if (!res.ok) throw new Error((await errBody(res)).error || 'Could not load the planning figures');
      return ((await res.json()) as { data: Planning }).data;
    },
  });
  const [slug, setSlug] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('plan');
  const upload = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), t = q.get('tab');
    if (q.get('brand')) setSlug(q.get('brand'));
    if (t === 'plan' || t === 'stock' || t === 'setup') setTab(t);
  }, []);
  const brand = data?.brands.find((b) => b.slug === slug) ?? data?.brands[0];
  const refresh = () => qc.invalidateQueries({ queryKey: ['planning'] });

  const downloadMaster = async () => {
    if (!data) return;
    const rows = masterRows(data.brands.map((b) => ({ slug: b.slug, bases: b.bases, setup: new Map(b.setup.map((s) => [skuKey(s.platform, s.sku), { model: s.model, casePack: s.casePack }])) })));
    rows[0][6] = `Units ${monthLabel(data.months[0])}`; rows[0][7] = `Units ${monthLabel(data.months[1])}`;
    save(await xlsxFile(`SKU master ${data.today}.xlsx`, [{ name: 'SKU master', rows }, { name: 'How to fill', rows: [
      ['Fill only columns E and F. Do not change Brand, Platform or SKU: Desk matches rows by them.'],
      ['Fulfilment: FBA = stock sits at Amazon (Seller Central, FBA). PO = the platform raises POs (Vendor Central, Cocoblu, Blinkit, BigBasket and the like). SELF = shipped from our or the brand\'s warehouse per order.'],
      ['Case pack: units in one carton. Quantities to send or to raise a PO for are rounded up to full cartons. Leave 1 if it does not matter.'],
      ['When done, upload the file on Desk: Planning → Upload filled SKU master.'],
    ] }]));
  };
  const uploadMaster = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const { rows, skipped } = readMaster(XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }));
      if (!rows.length) throw new Error('No rows could be read. Upload the SKU master downloaded from this page, with columns E and F filled.');
      const r = await put('/api/planning/setup', { rows }) as { saved: number; skipped: number };
      toast.success(`${r.saved} SKUs saved.${skipped + r.skipped ? ` ${skipped + r.skipped} rows skipped (unknown type, or not your brand).` : ''}`);
      await refresh();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  if (isLoading) return <div className="flex items-center gap-2 p-8 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Reading two months of sales for every brand…</div>;
  if (error || !data) return <p className={cn(card, 'm-6 text-sm text-red-600')}>{(error as Error)?.message ?? 'Could not load.'}</p>;
  if (!brand) return <p className={cn(card, 'm-6 text-sm')}>No brand with sales figures yet.</p>;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Planning · {monthLabel(data.month)}</h1>
          <p className={muted}>Worked out from the sell-out of {monthLabel(data.months[0])} and {monthLabel(data.months[1])}, over the days each platform has figures for.{isFetching ? ' Refreshing…' : ''}</p>
        </div>
        <button type="button" className={btn} onClick={downloadMaster}><Download className="mr-1 inline h-4 w-4" />SKU master Excel ({data.brands.length} brands)</button>
        <input ref={upload} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { void uploadMaster(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className={btn} disabled={busy} onClick={() => upload.current?.click()}><Upload className="mr-1 inline h-4 w-4" />Upload filled SKU master</button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className={cn(field, 'py-1.5')} value={brand.slug} onChange={(e) => setSlug(e.target.value)} aria-label="Brand">
          {data.brands.map((b) => <option key={b.slug} value={b.slug}>{b.name}{b.kam ? ` · ${b.kam}` : ''}</option>)}
        </select>
        {TABS.map((t) => <button key={t.key} type="button" onClick={() => setTab(t.key)} className={cn('rounded-lg px-3 py-1.5 text-sm', tab === t.key ? 'bg-[#2B246D] font-medium text-white dark:bg-[#7A71CF]' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5')}>{t.label}</button>)}
        <span className={muted}>Figures up to {dayText(brand.lastDate)}</span>
      </div>

      {tab === 'plan' && <PlanTab key={brand.slug} b={brand} data={data} onSaved={refresh} />}
      {tab === 'stock' && <StockTab key={brand.slug} b={brand} data={data} onSetup={() => setTab('setup')} />}
      {tab === 'setup' && <SetupTab key={brand.slug} b={brand} onSaved={refresh} />}
    </div>
  );
}

/** The link that was just made: shown once, to copy or send on WhatsApp. */
function MadeLink({ made }: { made: { title: string; url: string; emailed: boolean; sentToPhone: string | null; sentToEmail: string | null } }) {
  return (
    <div className={cn(card, 'flex flex-wrap items-center gap-2 border-emerald-300 dark:border-emerald-500/40')}>
      <p className="min-w-[200px] flex-1 text-sm text-gray-800 dark:text-gray-100">Approval link made{made.emailed ? ` and mailed to ${made.sentToEmail}` : ''}. It is shown only now: copy it or send it.<br /><span className="break-all text-xs text-gray-500">{made.url}</span></p>
      <button type="button" className={btn} onClick={() => { void navigator.clipboard.writeText(made.url); toast.success('Link copied.'); }}><Copy className="mr-1 inline h-4 w-4" />Copy</button>
      <a className={btn} target="_blank" rel="noreferrer" href={approvalWaLink(made.sentToPhone, approvalWaText(made.title, made.url))}><MessageCircle className="mr-1 inline h-4 w-4" />WhatsApp</a>
    </div>
  );
}
type Made = Parameters<typeof MadeLink>[0]['made'];

function PlanTab({ b, data, onSaved }: { b: PlanningBrand; data: Planning; onSaved: () => void }) {
  const saved = b.plan.saved, locked = saved?.status === 'APPROVED';
  const [growth, setGrowth] = useState(b.plan.growthPct);
  const [lines, setLines] = useState<TargetLine[]>(saved?.lines?.length ? saved.lines : b.plan.draft);
  const [dirty, setDirty] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<ApprovalPreset | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const base = useMemo(() => new Map(b.bases.map((x) => [skuKey(x.platform, x.sku), x])), [b.bases]);
  const t = totalsOf(lines), month = monthLabel(data.month), st = STATUS[saved?.status ?? 'DRAFT'];

  const redraft = (g: number) => { setGrowth(g); setLines(draftPlan(b.bases, data.month, { growthPct: g, lift: b.plan.lift, adBudget: b.plan.adBudget })); setDirty(true); };
  const edit = (i: number, k: 'units' | 'adSpend', v: number) => {
    setLines(lines.map((l, j) => (j !== i ? l : k === 'units' ? { ...l, units: v, revenue: Math.round(v * (base.get(skuKey(l.platform, l.sku))?.asp ?? (l.units ? l.revenue / l.units : 0))) } : { ...l, adSpend: v })));
    setDirty(true);
  };
  const store = async (requestId?: string) => {
    await put('/api/planning/target', { brand: b.slug, month: data.month, growthPct: growth, lines, ...(requestId ? { requestId } : {}) });
    setDirty(false); onSaved();
  };
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch (e) { toast.error((e as Error).message); } setBusy(false); };
  const file = () => xlsxFile(`${b.name} plan ${data.month}.xlsx`, [{ name: `Plan ${data.month}`, rows: planRows(lines, b.bases) }]);
  const send = () => run(async () => {
    if (dirty) await store();
    setPreset({
      kind: 'MONTHLY_PLAN', ref: `${b.slug}|${data.month}`, files: [await file()], title: `${b.name}: sales and ads plan for ${month}`,
      details: `Please review and approve the SKU-wise plan for ${month}.\n\nTarget sales: ${money(t.revenue, b.currency)} from ${int(t.units)} units.\nAds spend: ${money(t.adSpend, b.currency)}${t.revenue ? ` (${Math.round((t.adSpend / t.revenue) * 100)}% of sales)` : ''}.\n\nThe attached sheet has the target for every SKU on each platform, beside the units sold in ${monthLabel(data.months[0])} and ${monthLabel(data.months[1])}. Once you approve, this becomes our target for the month.`,
    });
  });

  return (
    <div className="space-y-3">
      <div className={cn(card, 'flex flex-wrap items-center gap-x-6 gap-y-2')}>
        <Chip t={st.t}>{st.label}</Chip>
        <p className="text-sm text-gray-800 dark:text-gray-100">Target <b>{money(t.revenue, b.currency)}</b> · {int(t.units)} units · ads <b>{money(t.adSpend, b.currency)}</b>{t.revenue ? ` (${Math.round((t.adSpend / t.revenue) * 100)}%)` : ''}</p>
        <label className="flex items-center gap-1 text-sm text-gray-700 dark:text-gray-200">Growth expected
          <input type="number" className={cn(field, 'w-20')} value={growth} disabled={locked} onChange={(e) => redraft(Number(e.target.value) || 0)} />%
        </label>
        <span className="flex-1" />
        {!locked && <button type="button" className={btn} disabled={busy} onClick={() => redraft(growth)}>Reset to draft</button>}
        <button type="button" className={btn} disabled={busy} onClick={() => run(async () => save(await file()))}><Download className="mr-1 inline h-4 w-4" />Excel</button>
        {!locked && <button type="button" className={btn} disabled={busy || !dirty} onClick={() => run(async () => { await store(); toast.success('Plan saved.'); })}>Save</button>}
        {!locked && <button type="button" className={primary} disabled={busy || !b.clientId || !lines.length} title={b.clientId ? '' : 'This brand is not linked to a client in Desk yet.'} onClick={send}><Send className="mr-1 inline h-4 w-4" />Send to brand for approval</button>}
      </div>
      <p className={muted}>
        {b.plan.events.length ? `Events counted: ${b.plan.events.join(', ')} (from Forecast in My Brands). ` : 'No events entered for this month in My Brands → Forecast. '}
        {b.plan.adBudget ? `Ads targets add up to the ad budget of ${money(b.plan.adBudget, b.currency)}.` : 'No ad budget entered for this month, so ads targets keep the last two months\' spend a day.'}
        {locked ? ' The brand has approved this plan, so it is locked.' : ''}
      </p>
      {made && <MadeLink made={made} />}
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <table className="min-w-full">
          <thead><tr>{['Platform', 'SKU', 'Product', `Units ${monthLabel(data.months[0])}`, `Units ${monthLabel(data.months[1])}`, 'Days counted', 'Target units', 'Target sales', 'Ads target'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {lines.map((l, i) => { const x = base.get(skuKey(l.platform, l.sku)); return (
              <tr key={`${l.platform}|${l.sku}`}>
                <td className={td}>{l.platform}</td><td className={cn(td, 'font-mono text-xs')}>{l.sku}</td><td className={cn(td, 'max-w-[260px] truncate')} title={l.product}>{l.product}</td>
                <td className={td}>{int(x?.months[0].units ?? 0)}</td><td className={td}>{int(x?.months[1].units ?? 0)}</td><td className={td}>{x ? x.months[0].days + x.months[1].days : '—'}</td>
                <td className={td}><input type="number" min={0} className={cn(field, 'w-24')} value={l.units} disabled={locked} onChange={(e) => edit(i, 'units', Math.max(0, Math.round(Number(e.target.value) || 0)))} /></td>
                <td className={td}>{money(l.revenue, b.currency)}</td>
                <td className={td}><input type="number" min={0} className={cn(field, 'w-28')} value={l.adSpend} disabled={locked} onChange={(e) => edit(i, 'adSpend', Math.max(0, Math.round(Number(e.target.value) || 0)))} /></td>
              </tr>
            ); })}
            {!lines.length && <tr><td className={td} colSpan={9}>No sales in the last two months to plan from.</td></tr>}
          </tbody>
        </table>
      </div>
      {preset && b.clientId && <CreateModal clientId={b.clientId} preset={preset} onClose={() => setPreset(null)} onMade={(m) => { setPreset(null); setMade(m); void run(() => store(m.id)); }} />}
    </div>
  );
}

function StockTab({ b, data, onSetup }: { b: PlanningBrand; data: Planning; onSetup: () => void }) {
  const [all, setAll] = useState(false);
  const [preset, setPreset] = useState<ApprovalPreset | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const s = stockSummary(b.stock), act = stockToDo(b.stock);
  const file = (lines = b.stock) => xlsxFile(`${b.name} stock and PO ${data.today}.xlsx`, [{ name: 'Stock and PO', rows: stockRows(lines) }]);
  const what = [s.po ? 'PO request' : '', s.fba ? 'FBA plan' : ''].filter(Boolean).join(' and ');
  const send = async () => {
    setPreset({
      kind: 'STOCK_PO', ref: `${b.slug}|${data.today}`, files: [await file(act)], title: `${b.name}: ${what}, ${dayText(data.today)}`,
      details: `Please approve the quantities below.\n\n${s.po ? `PO to raise: ${int(s.poQty)} units across ${s.po} products.\n` : ''}${s.fba ? `Stock to send to FBA: ${int(s.fbaQty)} units across ${s.fba} products.\n` : ''}\nThe attached sheet lists each product with its stock, how many days it lasts and the quantity needed.`,
    });
  };
  return (
    <div className="space-y-3">
      <div className={cn(card, 'flex flex-wrap items-center gap-x-4 gap-y-2')}>
        <div className="min-w-[240px] flex-1 text-sm text-gray-800 dark:text-gray-100">
          {s.po > 0 && <p>Raise PO for <b>{s.po} product{s.po === 1 ? '' : 's'}</b>: {int(s.poQty)} units.</p>}
          {s.fba > 0 && <p>Send <b>{s.fba} product{s.fba === 1 ? '' : 's'}</b> to FBA: {int(s.fbaQty)} units.</p>}
          {act.some((l) => l.urgent) && <p className="font-medium text-red-600 dark:text-red-400">{act.filter((l) => l.urgent).length} will run out in under {RULES.FBA.lead} days. Do these first.</p>}
          {!act.length && <p>Nothing to order today{s.noStock || s.unset ? ' on the products Desk can work out' : ': stock is enough on every product'}.</p>}
        </div>
        <button type="button" className={btn} onClick={async () => save(await file(all ? b.stock : act.length ? act : b.stock))}><Download className="mr-1 inline h-4 w-4" />Excel</button>
        <button type="button" className={primary} disabled={!act.length || !b.clientId} title={b.clientId ? '' : 'This brand is not linked to a client in Desk yet.'} onClick={send}><Send className="mr-1 inline h-4 w-4" />Send {what || 'request'} to the brand</button>
      </div>
      {made && <MadeLink made={made} />}
      {act.length > 0 && !all && (
        <div className={cn(card, 'overflow-x-auto p-0')}>
          <table className="min-w-full">
            <thead><tr>{['Product', 'In stock', 'Lasts', 'Order now'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">
              {act.map((l) => (
                <tr key={`${l.platform}|${l.sku}`}>
                  <td className={td}><span className="block max-w-[420px] truncate font-medium" title={l.product}>{l.product}</span><span className="text-xs text-gray-500">{l.platform} · {l.sku}</span></td>
                  <td className={td}>{int(l.stock)}{l.inbound ? <span className="text-xs text-gray-500"> + {int(l.inbound)} on the way</span> : null}</td>
                  <td className={cn(td, l.urgent && 'font-semibold text-red-600 dark:text-red-400')}>{Math.round(l.cover ?? 0)} days</td>
                  <td className={td}><Chip t={l.urgent ? 'bad' : 'warn'}>{l.action === 'RAISE_PO' ? 'Raise PO' : 'Send to FBA'} · {int(l.qty)}</Chip></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={cn(muted, 'min-w-[240px] flex-1')}>
          Desk keeps {RULES.PO.cover} days of stock on PO products and {RULES.FBA.cover} days on FBA products, counted from the last 30 days of sales.
          {s.noStock > 0 ? ` ${s.noStock} product${s.noStock === 1 ? ' has' : 's have'} no stock figure, so ${s.noStock === 1 ? 'it is' : 'they are'} left out.` : ''}
          {s.unset > 0 ? <> {s.unset} {s.unset === 1 ? 'is' : 'are'} not marked FBA or PO yet: <button type="button" className="text-violet-700 underline dark:text-violet-300" onClick={onSetup}>mark them in SKU setup</button>.</> : null}
        </p>
        <label className="flex items-center gap-1 text-sm text-gray-700 dark:text-gray-200"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show every product and the working</label>
      </div>
      {all && (
        <div className={cn(card, 'overflow-x-auto p-0')}>
          <table className="min-w-full">
            <thead><tr>{['Platform', 'SKU', 'Product', 'Type', 'Units a day', 'Stock', 'On the way', 'Days of cover', 'What to do', 'Quantity', 'Value'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">
              {b.stock.map((l) => (
                <tr key={`${l.platform}|${l.sku}`}>
                  <td className={td}>{l.platform}</td><td className={cn(td, 'font-mono text-xs')}>{l.sku}</td><td className={cn(td, 'max-w-[240px] truncate')} title={l.product}>{l.product}</td>
                  <td className={td}>{MODEL_LABEL[l.model]}</td><td className={td}>{l.drr.toFixed(1)}</td><td className={td}>{int(l.stock)}</td><td className={td}>{l.inbound ? int(l.inbound) : '—'}</td>
                  <td className={cn(td, l.urgent && 'font-semibold text-red-600 dark:text-red-400')}>{l.cover == null ? '—' : Math.round(l.cover)}</td>
                  <td className={td}><Chip t={ACTION_TONE[l.action]}>{ACTION_LABEL[l.action]}</Chip></td>
                  <td className={cn(td, 'font-semibold')}>{l.qty ? int(l.qty) : '—'}</td><td className={td}>{l.value ? money(l.value, b.currency) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {preset && b.clientId && <CreateModal clientId={b.clientId} preset={preset} onClose={() => setPreset(null)} onMade={(m) => { setPreset(null); setMade(m); }} />}
    </div>
  );
}

function SetupTab({ b, onSaved }: { b: PlanningBrand; onSaved: () => void }) {
  const [rows, setRows] = useState(b.setup);
  const [changed, setChanged] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const set = (i: number, v: Partial<{ model: Model; casePack: number }>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...v } : r))); setChanged(new Set(changed).add(i)); };
  const unconfirmed = rows.filter((r, i) => !r.confirmed && !changed.has(i)).length;
  const store = async (which: number[]) => {
    setBusy(true);
    try {
      await put('/api/planning/setup', { rows: which.map((i) => ({ brand: b.slug, platform: rows[i].platform, sku: rows[i].sku, model: rows[i].model, casePack: rows[i].casePack })) });
      toast.success(`${which.length} SKUs saved.`); setChanged(new Set()); onSaved();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className={cn(card, 'flex flex-wrap items-center gap-2')}>
        <p className="min-w-[220px] flex-1 text-sm text-gray-800 dark:text-gray-100">How each SKU is fulfilled decides its stock working: <b>FBA</b> says how much to send, <b>PO based</b> says how much PO to raise. {unconfirmed ? `${unconfirmed} are Desk's guess from the platform and not confirmed yet.` : 'All confirmed.'}</p>
        {unconfirmed > 0 && <button type="button" className={btn} disabled={busy} onClick={() => store(rows.map((_, i) => i))}>Confirm all as shown</button>}
        <button type="button" className={primary} disabled={busy || !changed.size} onClick={() => store([...changed])}>Save {changed.size || ''} change{changed.size === 1 ? '' : 's'}</button>
      </div>
      <div className={cn(card, 'overflow-x-auto p-0')}>
        <table className="min-w-full">
          <thead><tr>{['Platform', 'SKU', 'Product', 'Fulfilment', 'Case pack', ''].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {rows.map((r, i) => (
              <tr key={`${r.platform}|${r.sku}`}>
                <td className={td}>{r.platform}</td><td className={cn(td, 'font-mono text-xs')}>{r.sku}</td><td className={cn(td, 'max-w-[280px] truncate')}>{b.bases[i]?.product}</td>
                <td className={td}><select className={field} value={r.model} onChange={(e) => set(i, { model: e.target.value as Model })}>{MODELS.map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}</select></td>
                <td className={td}><input type="number" min={1} className={cn(field, 'w-20')} value={r.casePack} onChange={(e) => set(i, { casePack: Math.max(1, Math.round(Number(e.target.value) || 1)) })} /></td>
                <td className={td}>{changed.has(i) ? <Chip t="warn">Not saved</Chip> : r.confirmed ? <Chip t="good">Confirmed</Chip> : <Chip t="plain">Guess</Chip>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
