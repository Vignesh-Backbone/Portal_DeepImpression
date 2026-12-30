'use client';

/**
 * Retail: partner POs (RK World for Amazon, Flipkart Minutes for Flipkart) from the PO to the brand's payout, and the masters the prices are checked against.
 * Admins and the Operations team (Waseem and team). Rules: src/lib/retail/math.ts and access.ts.
 */
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, FileUp, Loader2, Pencil, Plus, Printer, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  CHANNELS, STAGE_LABEL, checkLines, gstOf, termsFor, orderMoney, parsePasted, unitPrices, type Appointment, type BrandTerms, type Discrepancy, type Payout, type Receipt,
  type RetailLine, type Stage,
} from '@/lib/retail/math';

interface Brand extends BrandTerms { id: string; name: string; partnerMargins: Record<string, number> | null; legalName: string | null; gstin: string | null; address: string | null; email: string | null; clientId: string | null; payoutDays: number; active: boolean; updatedByName: string | null }
interface Product { id: string; brandId: string; sku: string; asin: string | null; name: string | null; category: string | null; mrp: number | null; sellingPrice: number; gstRate: number | null; active: boolean }
interface FileRef { kind: string; fileId: string; name: string; at: string; by: string }
interface Order {
  id: string; number: string; partnerName: string; partnerPoNo: string; partnerPoDate: string; pricesExGst: boolean; brandId: string; brandName: string; stage: Stage; delivery: 'BRAND' | 'BACKBONE';
  lines: RetailLine[]; priceIssues: number; brandPo: { no: string; date: string } | null; confirmation: { at: string; by: string; byClient: boolean; deliverBy: string | null; note: string | null } | null;
  invoice: { no: string; date: string; amount: number } | null; ewayBill: { no: string; date: string } | null; brandInvoice: { no: string; date: string; amount: number } | null;
  appointments: Appointment[]; grn: { date: string; no: string | null } | null; paymentDueOn: string | null; receipts: Receipt[]; payouts: Payout[]; discrepancies: Discrepancy[]; files: FileRef[];
  notes: string | null; cancelledAt: string | null; cancelReason: string | null; createdByName: string; createdAt: string;
}
interface Partner { id: string; name: string; channel: string; paymentDays: number; active: boolean; updatedByName: string | null }
interface Masters { brands: Brand[]; products: Product[]; partners: Partner[]; clients: { id: string; name: string }[]; canEdit: boolean; canApprove: boolean }

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-700 dark:text-gray-100';
const strong = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-violet-300/55';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const rs = (v: number | null | undefined) => v == null ? '' : `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const pc = (v: number) => `${Math.round(v * 1000) / 10}%`;
const num = (v: string) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

async function api<T>(url: string, init?: { method: string; body: unknown }): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const res = await fetch(url, init ? { method: init.method, headers: isForm ? undefined : { 'Content-Type': 'application/json' }, body: isForm ? (init.body as FormData) : JSON.stringify(init.body) } : undefined);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.');
  return json.data as T;
}

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn(card, 'my-8 w-full p-5', wide ? 'max-w-5xl' : 'max-w-lg')}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className={cn('text-base font-semibold', strong)}>{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const Field = ({ l, children, className }: { l: string; children: ReactNode; className?: string }) => <label className={cn('block', className)}><span className={label}>{l}</span>{children}</label>;

const STAGE_TONE: Record<Stage, string> = {
  PRICE_HOLD: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300', BRAND_PO: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  BRAND_CONFIRM: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', DISPATCH: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  GRN: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', PAYMENT: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
  PAYOUT: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-300', CLOSED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  CANCELLED: 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
};
const StageChip = ({ s }: { s: Stage }) => <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', STAGE_TONE[s])}>{STAGE_LABEL[s]}</span>;

export default function Page() {
  return <Suspense><RetailPage /></Suspense>;
}

function RetailPage() {
  const [tab, setTab] = useState<'orders' | 'masters'>('orders');
  const [m, setM] = useState<Masters | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get('order'));
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [mm, oo] = await Promise.all([api<Masters>('/api/retail/masters'), api<Order[]>('/api/retail/orders')]);
      setM(mm); setOrders(oo); setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const upsert = (o: Order) => setOrders((list) => (list ?? []).some((x) => x.id === o.id) ? list!.map((x) => (x.id === o.id ? o : x)) : [o, ...(list ?? [])]);
  const open = orders?.find((o) => o.id === openId) ?? null;

  if (err) return <div className="p-6"><p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{err}</p></div>;
  if (!m || !orders) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading retail…</div>;

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={cn('text-xl font-semibold', strong)}>Retail</h1>
          <p className={cn('text-sm', muted)}>Partner PO → PO to brand → confirmation → appointment, invoice & e-way bill → GRN → partner payment → brand payout</p>
        </div>
        <div className="flex gap-2">
          {(['orders', 'masters'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn(ghost, tab === t && 'border-brand bg-brand/10 text-brand dark:text-violet-200')}>{t === 'orders' ? 'Orders' : 'Brands & products'}</button>
          ))}
          {tab === 'orders' && <button className={primary} onClick={() => setCreating(true)} disabled={!m.brands.length}><Plus className="h-4 w-4" /> New partner PO</button>}
        </div>
      </div>
      {tab === 'orders' ? <Orders orders={orders} onOpen={setOpenId} /> : <MastersView m={m} reload={load} />}
      {creating && <NewOrder m={m} onClose={() => setCreating(false)} onSaved={(o) => { upsert(o); setCreating(false); setOpenId(o.id); }} />}
      {open && <OrderView o={open} m={m} onClose={() => setOpenId(null)} onChange={upsert} />}
    </div>
  );
}

// ── Orders board ─────────────────────────────────────────────────────────────

function Orders({ orders, onOpen }: { orders: Order[]; onOpen: (id: string) => void }) {
  const [stage, setStage] = useState<Stage | 'OPEN' | 'ALL'>('OPEN');
  const now = today();
  const money = (o: Order) => orderMoney(o.lines, o.receipts, o.payouts);
  const open = orders.filter((o) => o.stage !== 'CLOSED' && o.stage !== 'CANCELLED');
  const tiles = [
    { k: 'PRICE_HOLD' as const, l: 'On price hold', n: open.filter((o) => o.stage === 'PRICE_HOLD').length },
    { k: 'BRAND_CONFIRM' as const, l: 'With the brand', n: open.filter((o) => o.stage === 'BRAND_PO' || o.stage === 'BRAND_CONFIRM').length },
    { k: 'DISPATCH' as const, l: 'Dispatch / GRN', n: open.filter((o) => o.stage === 'DISPATCH' || o.stage === 'GRN').length },
    { k: 'PAYMENT' as const, l: 'Partner owes', v: rs(open.filter((o) => o.stage === 'PAYMENT').reduce((s, o) => s + money(o).outstanding, 0)), n: open.filter((o) => o.stage === 'PAYMENT' && o.paymentDueOn && o.paymentDueOn < now).length, note: 'overdue' },
    { k: 'PAYOUT' as const, l: 'Owed to brands', v: rs(open.reduce((s, o) => s + money(o).owedToBrand, 0)), n: open.flatMap((o) => o.payouts).filter((p) => p.status !== 'PAID' && p.dueOn < now).length, note: 'late' },
  ];
  const shown = orders.filter((o) => stage === 'ALL' ? true : stage === 'OPEN' ? o.stage !== 'CLOSED' && o.stage !== 'CANCELLED' : stage === 'BRAND_CONFIRM' ? o.stage === 'BRAND_PO' || o.stage === 'BRAND_CONFIRM' : stage === 'DISPATCH' ? o.stage === 'DISPATCH' || o.stage === 'GRN' : o.stage === stage);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map((t) => (
          <button key={t.k} onClick={() => setStage(t.k)} className={cn(card, 'p-3 text-left hover:border-brand', stage === t.k && 'border-brand')}>
            <p className={cn('text-xs uppercase tracking-wide', muted)}>{t.l}</p>
            <p className={cn('mt-1 text-lg font-semibold', strong)}>{'v' in t ? t.v : t.n}</p>
            {'v' in t && <p className={cn('text-xs', t.n ? 'text-red-600' : muted)}>{t.n} {t.note}</p>}
          </button>
        ))}
      </div>
      <div className="flex gap-2 text-sm">
        {(['OPEN', 'ALL', 'CLOSED', 'CANCELLED'] as const).map((s) => <button key={s} onClick={() => setStage(s)} className={cn(ghost, stage === s && 'border-brand text-brand')}>{s === 'OPEN' ? 'Open' : s === 'ALL' ? 'All' : s === 'CLOSED' ? 'Closed' : 'Cancelled'}</button>)}
      </div>
      <div className={cn(card, 'overflow-x-auto')}>
        <table className="w-full">
          <thead className="border-b border-gray-100 dark:border-white/5"><tr><th className={th}>Order</th><th className={th}>Partner PO</th><th className={th}>Brand</th><th className={th}>Stage</th><th className={cn(th, 'text-right')}>Value</th><th className={cn(th, 'text-right')}>Received</th><th className={th}>Due</th></tr></thead>
          <tbody>
            {shown.map((o) => { const mo = money(o); return (
              <tr key={o.id} onClick={() => onOpen(o.id)} className="cursor-pointer border-b border-gray-50 hover:bg-gray-50 dark:border-white/5 dark:hover:bg-white/5">
                <td className={cn(td, strong)}>{o.number}</td>
                <td className={td}>{o.partnerName} {o.partnerPoNo}<br /><span className={cn('text-xs', muted)}>{day(o.partnerPoDate)}</span></td>
                <td className={td}>{o.brandName}</td>
                <td className={td}><StageChip s={o.stage} /></td>
                <td className={cn(td, 'text-right')}>{rs(mo.partnerValue)}</td>
                <td className={cn(td, 'text-right')}>{rs(mo.received)}</td>
                <td className={cn(td, o.paymentDueOn && o.paymentDueOn < today() && o.stage === 'PAYMENT' && 'text-red-600')}>{o.stage === 'PAYMENT' ? day(o.paymentDueOn) : ''}</td>
              </tr>
            ); })}
            {!shown.length && <tr><td className={cn(td, muted)} colSpan={7}>Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── New partner PO ───────────────────────────────────────────────────────────

function NewOrder({ m, onClose, onSaved }: { m: Masters; onClose: () => void; onSaved: (o: Order) => void }) {
  const brands = m.brands.filter((b) => b.active);
  const partners = m.partners.filter((p) => p.active);
  const [f, setF] = useState({ partnerName: partners[0]?.name ?? '', partnerPoNo: '', partnerPoDate: today(), pricesExGst: false, brandId: brands[0]?.id ?? '', delivery: 'BRAND' as 'BRAND' | 'BACKBONE', paste: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const brand = brands.find((b) => b.id === f.brandId);
  const partner = partners.find((p) => p.name === f.partnerName);
  const parsed = useMemo(() => parsePasted(f.paste), [f.paste]);
  const preview = useMemo(() => brand ? checkLines(parsed.lines, m.products.filter((p) => p.brandId === brand.id), termsFor(brand, partner?.id), f.pricesExGst) : [], [parsed, brand, partner, m.products, f.pricesExGst]);
  const save = async () => {
    setBusy(true);
    try { onSaved(await api<Order>('/api/retail/orders', { method: 'POST', body: { ...f, lines: parsed.lines } })); toast.success('PO recorded'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };
  return (
    <Dialog title="New partner PO" onClose={onClose} wide>
      <div className="grid gap-3 md:grid-cols-3">
        <Field l="Partner"><select className={input} value={f.partnerName} onChange={(e) => setF({ ...f, partnerName: e.target.value })}>{partners.map((p) => <option key={p.id} value={p.name}>{p.name} ({p.channel})</option>)}</select></Field>
        <Field l="Partner PO no"><input className={input} value={f.partnerPoNo} onChange={(e) => setF({ ...f, partnerPoNo: e.target.value })} /></Field>
        <Field l="PO date"><input type="date" className={input} value={f.partnerPoDate} onChange={(e) => setF({ ...f, partnerPoDate: e.target.value })} /></Field>
        <Field l="Brand"><select className={input} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field l="Who delivers"><select className={input} value={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.value as 'BRAND' | 'BACKBONE' })}><option value="BRAND">The brand, to the partner FC</option><option value="BACKBONE">Backbone warehouse ships it</option></select></Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.pricesExGst} onChange={(e) => setF({ ...f, pricesExGst: e.target.checked })} /> PO prices are before GST</label>
      </div>
      <Field l="PO lines: SKU or ASIN, quantity, unit price (paste from Excel)" className="mt-3">
        <textarea className={cn(input, 'h-32 font-mono')} placeholder={'SAHYA1LA2GCG\t10\t1364.35\nB0HVPG1WNL\t5\t714.35'} value={f.paste} onChange={(e) => setF({ ...f, paste: e.target.value })} />
      </Field>
      {parsed.skipped.length > 0 && <p className="mt-1 text-xs text-amber-700">Skipped {parsed.skipped.length} row(s) that were not "code, qty, price".</p>}
      {preview.length > 0 && <LinesTable lines={preview} />}
      {preview.some((l) => l.issue) && <p className="mt-2 flex items-center gap-1.5 text-sm text-red-700"><AlertTriangle className="h-4 w-4" /> Mismatches: the order will be saved on hold until a corrected PO comes.</p>}
      <Field l="Notes" className="mt-3"><input className={input} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Cancel</button><button className={primary} disabled={busy || !parsed.lines.length || !f.partnerPoNo || !partner} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save PO</button></div>
    </Dialog>
  );
}

function LinesTable({ lines, showFlow }: { lines: RetailLine[]; showFlow?: boolean }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-gray-100 dark:border-white/5">
      <table className="w-full">
        <thead><tr><th className={th}>SKU</th><th className={th}>Product</th><th className={cn(th, 'text-right')}>Qty</th><th className={cn(th, 'text-right')}>PO price</th><th className={cn(th, 'text-right')}>Master</th><th className={cn(th, 'text-right')}>Brand price</th>{showFlow && <><th className={cn(th, 'text-right')}>Confirmed</th><th className={cn(th, 'text-right')}>GRN</th></>}<th className={th}>Check</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={`${l.sku}-${i}`} className={cn('border-t border-gray-50 dark:border-white/5', l.issue && 'bg-red-50 dark:bg-red-500/10')}>
              <td className={td}>{l.sku}{l.asin && <span className={cn('block text-xs', muted)}>{l.asin}</span>}</td>
              <td className={td}>{l.name}</td>
              <td className={cn(td, 'text-right')}>{l.qty}</td>
              <td className={cn(td, 'text-right')}>{rs(l.poPrice)}</td>
              <td className={cn(td, 'text-right')}>{rs(l.expected)}</td>
              <td className={cn(td, 'text-right')}>{rs(l.brandIncl)}</td>
              {showFlow && <><td className={cn(td, 'text-right')}>{l.confirmedQty ?? ''}</td><td className={cn(td, 'text-right')}>{l.grnQty ?? ''}{l.damaged ? <span className="block text-xs text-red-600">{l.damaged} damaged</span> : null}</td></>}
              <td className={cn(td, l.issue ? 'text-red-700' : 'text-emerald-700')}>{l.issue ?? 'OK'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── One order ────────────────────────────────────────────────────────────────

function OrderView({ o, m, onClose, onChange }: { o: Order; m: Masters; onClose: () => void; onChange: (o: Order) => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (body: Record<string, unknown>, ok = 'Saved') => {
    setBusy(true);
    try { onChange(await api<Order>(`/api/retail/orders/${o.id}`, { method: 'PATCH', body })); toast.success(ok); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); return false; } finally { setBusy(false); }
  };
  const mo = orderMoney(o.lines, o.receipts, o.payouts);
  const live = o.stage !== 'CANCELLED';
  return (
    <Dialog title={`${o.number} · ${o.partnerName} PO ${o.partnerPoNo} · ${o.brandName}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-3">
        <StageChip s={o.stage} />
        <span className={cn('text-sm', muted)}>PO dated {day(o.partnerPoDate)} · {o.delivery === 'BRAND' ? 'brand delivers' : 'Backbone warehouse ships'} · added by {o.createdByName}</span>
        <a className={cn(ghost, 'ml-auto')} href={`/retail-po/${o.id}`} target="_blank" rel="noreferrer"><Printer className="h-4 w-4" /> PO to brand</a>
      </div>
      {o.cancelledAt && <p className="mt-3 rounded-lg bg-gray-100 p-3 text-sm dark:bg-white/5">Cancelled: {o.cancelReason}</p>}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[['Partner value', rs(mo.partnerValue)], ['Brand value', rs(mo.brandValue)], ['Backbone margin', rs(mo.margin)], ['Received', rs(mo.received)], ['Paid to brand', rs(mo.paidOut)]].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-gray-50 p-2.5 dark:bg-white/5"><p className={cn('text-xs', muted)}>{k}</p><p className={cn('font-semibold', strong)}>{v}</p></div>
        ))}
      </div>
      <LinesTable lines={o.lines} showFlow />

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Step n={1} t="Price check" done={o.priceIssues === 0}>
          {o.priceIssues > 0 ? (
            <>
              <p className="text-sm text-red-700">{o.priceIssues} line(s) do not match the master. Wait for a corrected PO, or fix the master if it is out of date and check again.</p>
              {live && !o.brandPo && <div className="mt-2 flex gap-2"><button className={ghost} disabled={busy} onClick={() => act({ action: 'recheck' }, 'Checked again')}>Check again against master</button><CorrectPo o={o} act={act} busy={busy} /></div>}
            </>
          ) : <p className="text-sm text-emerald-700">All prices match the master.</p>}
        </Step>
        <Step n={2} t="PO to brand (Tally number)" done={!!o.brandPo}>
          {o.brandPo ? <p className="text-sm">PO {o.brandPo.no} dated {day(o.brandPo.date)}</p> : live && o.priceIssues === 0 && <InlineForm fields={[{ k: 'no', l: 'Tally PO no' }, { k: 'date', l: 'Date', type: 'date', v: today() }]} busy={busy} label="Mark sent to brand" onSave={(v) => act({ action: 'brandPo', ...v }, 'PO marked sent')} />}
        </Step>
        <Step n={3} t="Brand confirms stock" done={!!o.confirmation}>
          {o.confirmation ? <p className="text-sm">Confirmed by {o.confirmation.by}{o.confirmation.byClient ? ' (brand login)' : ''}{o.confirmation.deliverBy ? `, ready by ${day(o.confirmation.deliverBy)}` : ''}. {o.confirmation.note}</p>
            : live && o.brandPo && <Confirm o={o} act={act} busy={busy} />}
        </Step>
        <Step n={4} t="Invoice & e-way bill" done={!!o.invoice && !!o.ewayBill}>
          <p className="text-sm">Our invoice: {o.invoice ? `${o.invoice.no} · ${day(o.invoice.date)} · ${rs(o.invoice.amount)}` : '—'}<br />E-way bill: {o.ewayBill ? `${o.ewayBill.no} · ${day(o.ewayBill.date)}` : '—'}<br />Brand&apos;s invoice: {o.brandInvoice ? `${o.brandInvoice.no} · ${rs(o.brandInvoice.amount)}` : '—'}</p>
          {live && o.confirmation && <div className="mt-2 flex flex-wrap gap-2">
            <Popup label="Our invoice (Tally)" fields={[{ k: 'no', l: 'Invoice no' }, { k: 'date', l: 'Date', type: 'date', v: today() }, { k: 'amount', l: 'Amount incl. GST', type: 'number', v: String(mo.partnerValue) }]} onSave={(v) => act({ action: 'invoice', ...v, amount: num(v.amount) })} busy={busy} />
            <Popup label="E-way bill" fields={[{ k: 'no', l: 'E-way bill no' }, { k: 'date', l: 'Date', type: 'date', v: today() }]} onSave={(v) => act({ action: 'eway', ...v })} busy={busy} />
            <Popup label="Brand's invoice" fields={[{ k: 'no', l: 'Invoice no' }, { k: 'date', l: 'Date', type: 'date', v: today() }, { k: 'amount', l: 'Amount incl. GST', type: 'number', v: String(mo.brandValue) }]} onSave={(v) => act({ action: 'brandInvoice', ...v, amount: num(v.amount) })} busy={busy} />
          </div>}
        </Step>
        <Step n={5} t="Appointments" done={o.appointments.some((a) => a.status === 'DELIVERED')}>
          {o.appointments.map((a) => (
            <div key={a.id} className="mb-1 flex items-center justify-between gap-2 text-sm">
              <span>{day(a.date)} {a.slot} · {a.fc ?? 'FC'} · {a.units} units · ref {a.ref ?? '—'} · <b>{a.status.toLowerCase()}</b></span>
              {live && !o.grn && <Popup small label="Edit" fields={apptFields(a)} onSave={(v) => act({ action: 'appointment', id: a.id, ...apptBody(v) })} busy={busy} />}
            </div>
          ))}
          {live && o.confirmation && !o.grn && <Popup label="Book appointment" fields={apptFields(null, o.lines.reduce((s, l) => s + (l.confirmedQty ?? l.qty), 0))} onSave={(v) => act({ action: 'appointment', ...apptBody(v) }, 'Appointment saved')} busy={busy} />}
        </Step>
        <Step n={6} t="GRN" done={!!o.grn}>
          {o.grn ? <p className="text-sm">GRN {o.grn.no ?? ''} on {day(o.grn.date)}. Partner payment due {day(o.paymentDueOn)}.</p> : live && o.confirmation && <Grn o={o} act={act} busy={busy} />}
        </Step>
        <Step n={7} t="Partner payment" done={!!o.grn && mo.outstanding <= 0.5}>
          {o.receipts.map((r) => <p key={r.id} className="text-sm">{day(r.date)} · {rs(r.amount)}{r.utr ? ` · UTR ${r.utr}` : ''} · in cashflow & P&L</p>)}
          {o.grn && <p className={cn('text-sm', muted)}>Still due: {rs(mo.outstanding)}{o.paymentDueOn ? ` (by ${day(o.paymentDueOn)})` : ''}</p>}
          {live && o.grn && mo.outstanding > 0.5 && <Popup label="Record payment received" fields={[{ k: 'date', l: 'Date in bank', type: 'date', v: today() }, { k: 'amount', l: 'Amount', type: 'number', v: String(mo.outstanding) }, { k: 'utr', l: 'UTR / reference' }, { k: 'note', l: 'Note (deductions etc.)' }]} onSave={(v) => act({ action: 'receipt', ...v, amount: num(v.amount) }, 'Payment recorded')} busy={busy} />}
        </Step>
        <Step n={8} t="Pay the brand" done={o.payouts.length > 0 && o.payouts.every((p) => p.status === 'PAID')}>
          {o.payouts.map((p) => (
            <div key={p.id} className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{rs(p.amount)} · due {day(p.dueOn)} · <b>{p.status.toLowerCase()}</b>{p.approvedBy ? ` by ${p.approvedBy}` : ''}{p.utr ? ` · UTR ${p.utr}` : ''}</span>
              {p.status === 'PENDING' && m.canApprove && <button className={ghost} disabled={busy} onClick={() => act({ action: 'approvePayout', payoutId: p.id }, 'Approved')}>Approve</button>}
              {p.status === 'PENDING' && !m.canApprove && <span className={cn('text-xs', muted)}>Waiting for Anju or Waseem</span>}
              {p.status === 'APPROVED' && <Popup small label="Mark paid" fields={[{ k: 'paidOn', l: 'Paid on', type: 'date', v: today() }, { k: 'utr', l: 'UTR' }]} onSave={(v) => act({ action: 'payoutPaid', payoutId: p.id, ...v }, 'Marked paid')} busy={busy} />}
            </div>
          ))}
          <p className={cn('mt-1 text-xs', muted)}>Desk never moves money: pay from the bank, then record the UTR here.</p>
        </Step>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className={cn(card, 'p-3')}>
          <p className={cn('mb-2 text-sm font-semibold', strong)}>Price support & discrepancies (told to the brand)</p>
          {o.discrepancies.map((d) => (
            <div key={d.id} className="mb-1 flex items-center justify-between gap-2 text-sm">
              <span>{d.kind.replace('_', ' ').toLowerCase()}{d.amount != null ? ` · ${rs(d.amount)}` : ''}: {d.note}</span>
              {d.shared ? <span className="text-xs text-emerald-700">shared</span> : <button className={ghost} onClick={() => act({ action: 'discrepancyShared', id: d.id })}>Mark told</button>}
            </div>
          ))}
          <Popup label="Add" fields={[{ k: 'kind', l: 'Kind', options: ['PRICE_SUPPORT', 'SHORTAGE', 'DAMAGE', 'DEDUCTION', 'OTHER'] }, { k: 'amount', l: 'Amount (optional)', type: 'number' }, { k: 'note', l: 'What happened' }, { k: 'shared', l: 'Already told the brand?', options: ['no', 'yes'] }]} onSave={(v) => act({ action: 'discrepancy', kind: v.kind, amount: v.amount ? num(v.amount) : null, note: v.note, shared: v.shared === 'yes' })} busy={busy} />
        </div>
        <Files o={o} onChange={onChange} />
      </div>
      {live && !o.receipts.length && <div className="mt-4 flex justify-end"><Popup label="Cancel order" fields={[{ k: 'reason', l: 'Why' }]} onSave={(v) => act({ action: 'cancel', ...v }, 'Cancelled')} busy={busy} /></div>}
    </Dialog>
  );
}

const apptFields = (a: Appointment | null, units = 0): PopField[] => [
  { k: 'date', l: 'Date', type: 'date', v: a?.date ?? today() }, { k: 'slot', l: 'Slot', v: a?.slot ?? '' }, { k: 'fc', l: 'FC / warehouse', v: a?.fc ?? '' },
  { k: 'ref', l: 'Appointment ID', v: a?.ref ?? '' }, { k: 'units', l: 'Units', type: 'number', v: String(a?.units ?? units) }, { k: 'vehicle', l: 'Vehicle / transporter', v: a?.vehicle ?? '' },
  { k: 'status', l: 'Status', options: ['BOOKED', 'RESCHEDULED', 'DELIVERED', 'MISSED', 'CANCELLED'], v: a?.status ?? 'BOOKED' }, { k: 'note', l: 'Note', v: a?.note ?? '' },
];
const apptBody = (v: Record<string, string>) => ({ ...v, units: Math.floor(num(v.units)) });

function Step({ n, t, done, children }: { n: number; t: string; done: boolean; children: ReactNode }) {
  return (
    <div className={cn(card, 'p-3', done && 'border-emerald-200 dark:border-emerald-500/30')}>
      <p className={cn('mb-2 text-sm font-semibold', strong)}><span className={cn('mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full text-xs', done ? 'bg-emerald-600 text-white' : 'bg-gray-200 text-gray-700 dark:bg-white/10 dark:text-gray-200')}>{n}</span>{t}</p>
      {children}
    </div>
  );
}

interface PopField { k: string; l: string; type?: string; v?: string; options?: string[] }
function InlineForm({ fields, onSave, busy, label: btn }: { fields: PopField[]; onSave: (v: Record<string, string>) => Promise<boolean>; busy: boolean; label: string }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.k, f.v ?? f.options?.[0] ?? ''])));
  return (
    <div className="flex flex-wrap items-end gap-2">
      {fields.map((f) => <Field key={f.k} l={f.l} className="min-w-[8rem] flex-1">{f.options ? <select className={input} value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })}>{f.options.map((o) => <option key={o}>{o}</option>)}</select> : <input type={f.type ?? 'text'} className={input} value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />}</Field>)}
      <button className={primary} disabled={busy} onClick={() => void onSave(v)}>{btn}</button>
    </div>
  );
}
function Popup({ label: btn, fields, onSave, busy, small }: { label: string; fields: PopField[]; onSave: (v: Record<string, string>) => Promise<boolean>; busy: boolean; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={cn(ghost, small && 'px-2 py-1 text-xs')} onClick={() => setOpen(true)}>{small ? <Pencil className="h-3 w-3" /> : null}{btn}</button>
      {open && <Dialog title={btn} onClose={() => setOpen(false)}><div className="space-y-3"><InlineForm fields={fields} busy={busy} label="Save" onSave={async (v) => { const ok = await onSave(v); if (ok) setOpen(false); return ok; }} /></div></Dialog>}
    </>
  );
}

function CorrectPo({ o, act, busy }: { o: Order; act: (b: Record<string, unknown>, ok?: string) => Promise<boolean>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ partnerPoNo: o.partnerPoNo, partnerPoDate: o.partnerPoDate, pricesExGst: o.pricesExGst, paste: o.lines.map((l) => `${l.sku}\t${l.qty}\t${o.pricesExGst ? Math.round((l.poPrice / (1 + l.gstRate)) * 100) / 100 : l.poPrice}`).join('\n') });
  const parsed = parsePasted(f.paste);
  return (
    <>
      <button className={ghost} onClick={() => setOpen(true)}>Corrected PO came</button>
      {open && <Dialog title="Corrected partner PO" onClose={() => setOpen(false)} wide>
        <div className="grid gap-3 md:grid-cols-3">
          <Field l="PO no"><input className={input} value={f.partnerPoNo} onChange={(e) => setF({ ...f, partnerPoNo: e.target.value })} /></Field>
          <Field l="PO date"><input type="date" className={input} value={f.partnerPoDate} onChange={(e) => setF({ ...f, partnerPoDate: e.target.value })} /></Field>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.pricesExGst} onChange={(e) => setF({ ...f, pricesExGst: e.target.checked })} /> Prices before GST</label>
        </div>
        <Field l="Lines: SKU or ASIN, quantity, unit price" className="mt-3"><textarea className={cn(input, 'h-40 font-mono')} value={f.paste} onChange={(e) => setF({ ...f, paste: e.target.value })} /></Field>
        <div className="mt-3 flex justify-end"><button className={primary} disabled={busy || !parsed.lines.length} onClick={async () => { if (await act({ action: 'correctPo', partnerPoNo: f.partnerPoNo, partnerPoDate: f.partnerPoDate, pricesExGst: f.pricesExGst, lines: parsed.lines }, 'Checked the corrected PO')) setOpen(false); }}>Check & save</button></div>
      </Dialog>}
    </>
  );
}

function Confirm({ o, act, busy }: { o: Order; act: (b: Record<string, unknown>, ok?: string) => Promise<boolean>; busy: boolean }) {
  const [q, setQ] = useState<Record<string, string>>(Object.fromEntries(o.lines.map((l) => [l.sku, String(l.qty)])));
  const [deliverBy, setDeliverBy] = useState('');
  const [note, setNote] = useState('');
  return (
    <div className="space-y-2">
      <p className={cn('text-xs', muted)}>Record what the brand confirmed (or the brand can confirm from its own dashboard).</p>
      {o.lines.map((l) => <div key={l.sku} className="flex items-center gap-2 text-sm"><span className="flex-1">{l.sku} (PO {l.qty})</span><input type="number" min={0} max={l.qty} className={cn(input, 'w-24')} value={q[l.sku]} onChange={(e) => setQ({ ...q, [l.sku]: e.target.value })} /></div>)}
      <div className="flex gap-2"><Field l="Ready by" className="flex-1"><input type="date" className={input} value={deliverBy} onChange={(e) => setDeliverBy(e.target.value)} /></Field><Field l="Note" className="flex-1"><input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      <button className={primary} disabled={busy} onClick={() => act({ action: 'confirm', lines: o.lines.map((l) => ({ sku: l.sku, qty: Math.floor(num(q[l.sku])) })), deliverBy: deliverBy || null, note: note || null }, 'Confirmation saved')}>Save confirmation</button>
    </div>
  );
}

function Grn({ o, act, busy }: { o: Order; act: (b: Record<string, unknown>, ok?: string) => Promise<boolean>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(o.lines.map((l) => ({ sku: l.sku, grnQty: String(l.confirmedQty ?? l.qty), damaged: '0' })));
  const [d, setD] = useState({ date: today(), no: '' });
  return (
    <>
      <button className={ghost} onClick={() => setOpen(true)}>Record GRN</button>
      {open && <Dialog title="GRN from the partner" onClose={() => setOpen(false)}>
        <div className="grid grid-cols-2 gap-2"><Field l="GRN date"><input type="date" className={input} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field><Field l="GRN no"><input className={input} value={d.no} onChange={(e) => setD({ ...d, no: e.target.value })} /></Field></div>
        <div className="mt-3 space-y-2">{rows.map((r, i) => (
          <div key={r.sku} className="flex items-center gap-2 text-sm"><span className="flex-1">{r.sku}</span>
            <input aria-label="Accepted" type="number" className={cn(input, 'w-24')} value={r.grnQty} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, grnQty: e.target.value } : x)))} />
            <input aria-label="Damaged" type="number" className={cn(input, 'w-20')} value={r.damaged} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, damaged: e.target.value } : x)))} />
          </div>))}
          <p className={cn('text-xs', muted)}>Accepted · damaged/rejected</p>
        </div>
        <div className="mt-3 flex justify-end"><button className={primary} disabled={busy} onClick={async () => { if (await act({ action: 'grn', date: d.date, no: d.no || null, lines: rows.map((r) => ({ sku: r.sku, grnQty: Math.floor(num(r.grnQty)), damaged: Math.floor(num(r.damaged)) })) }, 'GRN saved')) setOpen(false); }}>Save GRN</button></div>
      </Dialog>}
    </>
  );
}

const KINDS: [string, string][] = [['PARTNER_PO', 'Partner PO'], ['BRAND_PO', 'PO to brand'], ['BRAND_CONFIRMATION', 'Brand confirmation'], ['INVOICE', 'Invoice to partner'], ['EWAY', 'E-way bill'], ['BRAND_INVOICE', 'Brand invoice'], ['APPOINTMENT', 'Appointment'], ['GRN', 'GRN'], ['PAYMENT_ADVICE', 'Payment advice'], ['PAYOUT_PROOF', 'Payout proof'], ['OTHER', 'Other']];
function Files({ o, onChange }: { o: Order; onChange: (o: Order) => void }) {
  const [kind, setKind] = useState('PARTNER_PO');
  const [busy, setBusy] = useState(false);
  const up = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file); fd.append('kind', kind);
    setBusy(true);
    try { onChange(await api<Order>(`/api/retail/orders/${o.id}/files`, { method: 'POST', body: fd })); toast.success('Saved to Drive'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed.'); } finally { setBusy(false); }
  };
  return (
    <div className={cn(card, 'p-3')}>
      <p className={cn('mb-2 text-sm font-semibold', strong)}>Documents (saved on Drive)</p>
      {o.files.map((f) => <a key={f.fileId} className="block text-sm text-brand underline" href={`/api/retail/orders/${o.id}/files?fileId=${encodeURIComponent(f.fileId)}`} target="_blank" rel="noreferrer">{KINDS.find(([k]) => k === f.kind)?.[1] ?? f.kind}: {f.name}</a>)}
      <div className="mt-2 flex gap-2">
        <select className={cn(input, 'w-48')} value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className={cn(ghost, 'cursor-pointer')}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} Upload<input type="file" className="hidden" accept=".pdf,image/*,.xlsx,.xls" onChange={(e) => void up(e.target.files?.[0])} /></label>
      </div>
    </div>
  );
}

// ── Brands & products ────────────────────────────────────────────────────────

function MastersView({ m, reload }: { m: Masters; reload: () => Promise<void> }) {
  const [brandId, setBrandId] = useState(m.brands[0]?.id ?? '');
  const [editBrand, setEditBrand] = useState<Brand | 'new' | null>(null);
  const [editProduct, setEditProduct] = useState<Product | 'new' | null>(null);
  const [editPartner, setEditPartner] = useState<Partner | 'new' | null>(null);
  const [priceFor, setPriceFor] = useState(m.partners.find((p) => p.active)?.id ?? '');
  const [busy, setBusy] = useState(false);
  const brand = m.brands.find((b) => b.id === brandId);
  const terms = brand ? termsFor(brand, priceFor) : null;
  const products = m.products.filter((p) => p.brandId === brandId);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    setBusy(true);
    try {
      const r = await api<{ brands: number; brandsNew: number; productsNew: number; productsUpdated: number; skipped: string[] }>('/api/retail/masters', { method: 'POST', body: fd });
      toast.success(`${r.brands} brands, ${r.productsNew} new and ${r.productsUpdated} updated products${r.skipped.length ? `, ${r.skipped.length} rows skipped` : ''}`);
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Import failed.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className={cn(card, 'p-4')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={cn('text-sm font-semibold', strong)}>Retail partners</p>
          {m.canEdit && <button className={ghost} onClick={() => setEditPartner('new')}><Plus className="h-4 w-4" /> Partner</button>}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {m.partners.map((p) => (
            <div key={p.id} className={cn('flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm dark:border-white/10', !p.active && 'opacity-50')}>
              <span className={strong}>{p.name}</span><span className={muted}>{p.channel} · pays {p.paymentDays} days after GRN{p.active ? '' : ' · off'}</span>
              {m.canEdit && <button aria-label={`Edit ${p.name}`} className="rounded p-1 hover:bg-gray-100 dark:hover:bg-white/10" onClick={() => setEditPartner(p)}><Pencil className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {m.brands.map((b) => <button key={b.id} onClick={() => setBrandId(b.id)} className={cn(ghost, brandId === b.id && 'border-brand text-brand', !b.active && 'opacity-60')}>{b.name}</button>)}
        {m.canEdit && <>
          <button className={ghost} onClick={() => setEditBrand('new')}><Plus className="h-4 w-4" /> Brand</button>
          <label className={cn(ghost, 'cursor-pointer')}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Import master Excel<input type="file" className="hidden" accept=".xlsx,.xls" onChange={(e) => void importFile(e.target.files?.[0])} /></label>
        </>}
      </div>
      {!m.canEdit && <p className={cn('text-sm', muted)}>Only Vineeth, Anju, Prejith or Waseem can change brands, products and margins.</p>}
      {!m.brands.length && <p className={cn('text-sm', muted)}>No brands yet. Import the master Excel (the &quot;RK World Internal Master&quot; format) or add a brand.</p>}
      {brand && (
        <div className={cn(card, 'p-4')}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className={cn('text-base font-semibold', strong)}>{brand.name} <span className={cn('text-sm font-normal', muted)}>{brand.legalName}</span></p>
              <p className={cn('text-sm', muted)}>Partner margin {m.partners.filter((p) => p.active).map((p) => `${p.name} ${pc(termsFor(brand, p.id).rkMargin)}`).join(', ') || pc(brand.rkMargin)} · Backbone commission {pc(brand.commissionPct)} on {brand.commissionBase === 'EX' ? 'value before GST' : 'value incl. GST'} · IXD ₹{brand.ixdPerUnit}/unit {brand.ixdUpfront ? 'taken off upfront' : 'not taken off'} · default GST {pc(brand.defaultGst)} · brand paid {brand.payoutDays} days after receipt</p>
              <p className={cn('text-sm', muted)}>GSTIN {brand.gstin ?? '—'} · client dashboard: {m.clients.find((c) => c.id === brand.clientId)?.name ?? 'not linked'}{brand.updatedByName ? ` · last changed by ${brand.updatedByName}` : ''}</p>
            </div>
            {m.canEdit && <div className="flex gap-2"><button className={ghost} onClick={() => setEditBrand(brand)}><Pencil className="h-4 w-4" /> Edit brand</button><button className={ghost} onClick={() => setEditProduct('new')}><Plus className="h-4 w-4" /> Product</button></div>}
          </div>
          {m.partners.length > 1 && <div className="mt-3 flex items-center gap-2 text-sm"><span className={muted}>Prices for</span><select className={cn(input, 'w-auto py-1')} value={priceFor} onChange={(e) => setPriceFor(e.target.value)}>{m.partners.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>SKU / ASIN</th><th className={th}>Product</th><th className={cn(th, 'text-right')}>MRP</th><th className={cn(th, 'text-right')}>Selling price</th><th className={cn(th, 'text-right')}>GST</th><th className={cn(th, 'text-right')}>Partner price</th><th className={cn(th, 'text-right')}>Brand price ex-GST</th><th className={cn(th, 'text-right')}>Margin / unit</th><th /></tr></thead>
              <tbody>
                {products.map((p) => { const u = unitPrices(p.sellingPrice, gstOf(p, brand), terms ?? brand); return (
                  <tr key={p.id} className={cn('border-t border-gray-50 dark:border-white/5', !p.active && 'opacity-50')}>
                    <td className={td}>{p.sku}<span className={cn('block text-xs', muted)}>{p.asin}</span></td>
                    <td className={td}>{p.name}<span className={cn('block text-xs', muted)}>{p.category}</span></td>
                    <td className={cn(td, 'text-right')}>{rs(p.mrp)}</td><td className={cn(td, 'text-right')}>{rs(p.sellingPrice)}</td><td className={cn(td, 'text-right')}>{pc(u.gstRate)}</td>
                    <td className={cn(td, 'text-right')}>{rs(u.partnerIncl)}</td><td className={cn(td, 'text-right')}>{rs(u.brandEx)}</td><td className={cn(td, 'text-right')}>{rs(u.margin)}</td>
                    <td className={td}>{m.canEdit && <button aria-label="Edit product" className="rounded p-1 hover:bg-gray-100 dark:hover:bg-white/10" onClick={() => setEditProduct(p)}><Pencil className="h-3.5 w-3.5" /></button>}</td>
                  </tr>
                ); })}
                {!products.length && <tr><td className={cn(td, muted)} colSpan={9}>No products yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {editPartner && <PartnerForm p={editPartner === 'new' ? null : editPartner} onClose={() => setEditPartner(null)} onSaved={async () => { setEditPartner(null); await reload(); }} />}
      {editBrand && <BrandForm b={editBrand === 'new' ? null : editBrand} partners={m.partners} clients={m.clients} onClose={() => setEditBrand(null)} onSaved={async (b) => { setEditBrand(null); setBrandId(b.id); await reload(); }} />}
      {editProduct && brand && <ProductForm p={editProduct === 'new' ? null : editProduct} brand={brand} onClose={() => setEditProduct(null)} onSaved={async () => { setEditProduct(null); await reload(); }} />}
    </div>
  );
}

function BrandForm({ b, partners, clients, onClose, onSaved }: { b: Brand | null; partners: Partner[]; clients: Masters['clients']; onClose: () => void; onSaved: (b: Brand) => Promise<void> }) {
  const [f, setF] = useState({
    name: b?.name ?? '', legalName: b?.legalName ?? '', gstin: b?.gstin ?? '', address: b?.address ?? '', email: b?.email ?? '', clientId: b?.clientId ?? '',
    rkMargin: String((b?.rkMargin ?? 0.35) * 100), commissionPct: String((b?.commissionPct ?? 0.05) * 100), commissionBase: b?.commissionBase ?? 'EX',
    ixdPerUnit: String(b?.ixdPerUnit ?? 5), ixdUpfront: b?.ixdUpfront ?? true, defaultGst: String((b?.defaultGst ?? 0.18) * 100), payoutDays: String(b?.payoutDays ?? 7), active: b?.active ?? true,
  });
  const [margins, setMargins] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(b?.partnerMargins ?? {}).map(([k, v]) => [k, String(Math.round(v * 1000) / 10)])));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const partnerMargins = Object.fromEntries(Object.entries(margins).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, num(v) / 100]));
      const row = await api<Brand>('/api/retail/brands', { method: 'POST', body: { id: b?.id, ...f, partnerMargins, rkMargin: num(f.rkMargin) / 100, commissionPct: num(f.commissionPct) / 100, ixdPerUnit: num(f.ixdPerUnit), defaultGst: num(f.defaultGst) / 100, payoutDays: Math.floor(num(f.payoutDays)) } });
      toast.success('Brand saved'); await onSaved(row);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };
  const t = (k: keyof typeof f, l: string, type = 'text') => <Field l={l}><input type={type} className={input} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Dialog title={b ? `Edit ${b.name}` : 'New brand'} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        {t('name', 'Brand')}{t('legalName', 'Legal name')}{t('gstin', 'GSTIN')}{t('email', 'PO email')}
        <Field l="Address" className="col-span-2"><input className={input} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        {t('rkMargin', 'Partner margin % (default)', 'number')}{t('commissionPct', 'Backbone commission %', 'number')}
        {partners.filter((p) => p.active).map((p) => <Field key={p.id} l={`${p.name} margin % (blank = default)`}><input type="number" className={input} value={margins[p.id] ?? ''} placeholder={f.rkMargin} onChange={(e) => setMargins({ ...margins, [p.id]: e.target.value })} /></Field>)}
        <Field l="Commission on"><select className={input} value={f.commissionBase} onChange={(e) => setF({ ...f, commissionBase: e.target.value })}><option value="EX">Value before GST</option><option value="INCL">Value incl. GST</option></select></Field>
        {t('ixdPerUnit', 'IXD ₹ per unit', 'number')}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ixdUpfront} onChange={(e) => setF({ ...f, ixdUpfront: e.target.checked })} /> Take IXD off the brand price upfront</label>
        {t('defaultGst', 'Default GST %', 'number')}{t('payoutDays', 'Pay brand within (days)', 'number')}
        <Field l="Client dashboard"><select className={input} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Not linked</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>Changes apply to new POs and price checks. Orders already made keep their prices.</p>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Cancel</button><button className={primary} disabled={busy || !f.name} onClick={save}>Save</button></div>
    </Dialog>
  );
}

function ProductForm({ p, brand, onClose, onSaved }: { p: Product | null; brand: Brand; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ sku: p?.sku ?? '', asin: p?.asin ?? '', name: p?.name ?? '', category: p?.category ?? '', mrp: p?.mrp != null ? String(p.mrp) : '', sellingPrice: p ? String(p.sellingPrice) : '', gstRate: p?.gstRate != null ? String(p.gstRate * 100) : '', active: p?.active ?? true });
  const [busy, setBusy] = useState(false);
  const sp = num(f.sellingPrice), gst = f.gstRate === '' ? brand.defaultGst : num(f.gstRate) / 100;
  const u = sp > 0 ? unitPrices(sp, gst, brand) : null;
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/retail/products', { method: 'POST', body: { id: p?.id, brandId: brand.id, sku: f.sku, asin: f.asin || null, name: f.name || null, category: f.category || null, mrp: f.mrp === '' ? null : num(f.mrp), sellingPrice: sp, gstRate: f.gstRate === '' ? null : gst, active: f.active } });
      toast.success('Product saved'); await onSaved();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };
  const t = (k: keyof typeof f, l: string, type = 'text') => <Field l={l}><input type={type} className={input} value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Dialog title={p ? `Edit ${p.sku}` : `New ${brand.name} product`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        {t('sku', 'SKU')}{t('asin', 'ASIN')}{t('name', 'Product name')}{t('category', 'Category')}{t('mrp', 'MRP', 'number')}{t('sellingPrice', 'Selling price', 'number')}{t('gstRate', `GST % (blank = ${pc(brand.defaultGst)})`, 'number')}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
      {u && <p className={cn('mt-3 text-sm', muted)}>Partner price {rs(u.partnerIncl)} incl. GST · brand price {rs(u.brandEx)} ex-GST ({rs(u.brandIncl)} incl.) · Backbone keeps {rs(u.margin)} per unit</p>}
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Cancel</button><button className={primary} disabled={busy || !f.sku || !(sp > 0)} onClick={save}>Save</button></div>
    </Dialog>
  );
}

function PartnerForm({ p, onClose, onSaved }: { p: Partner | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ name: p?.name ?? '', channel: p?.channel ?? 'Amazon', paymentDays: String(p?.paymentDays ?? 45), active: p?.active ?? true });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/retail/partners', { method: 'POST', body: { id: p?.id, ...f, paymentDays: Math.floor(num(f.paymentDays)) } });
      toast.success('Partner saved'); await onSaved();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  };
  return (
    <Dialog title={p ? `Edit ${p.name}` : 'New retail partner'} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Field l="Partner"><input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field l="Marketplace"><select className={input} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field l="Pays (days after GRN)"><input type="number" className={input} value={f.paymentDays} onChange={(e) => setF({ ...f, paymentDays: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>Each brand can have its own margin for this partner (Edit brand). New partner POs use the payment days from here.</p>
      <div className="mt-4 flex justify-end gap-2"><button className={ghost} onClick={onClose}>Cancel</button><button className={primary} disabled={busy || !f.name} onClick={save}>Save</button></div>
    </Dialog>
  );
}
