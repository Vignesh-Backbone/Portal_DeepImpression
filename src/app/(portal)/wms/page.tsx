'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Loader2, PackagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { MOVE_LABEL, OUT_KINDS, OUT_LABEL } from '@/lib/wms/rules';
import { cn } from '@/lib/utils';

interface ClientRow { id: string; name: string; skus: number }
interface SkuRow { id: string; clientId: string; sku: string; name: string; barcode: string | null; hsn: string | null; unit: string; lowStock: number | null; active: boolean; good: number; damaged: number; incoming: number; low: boolean }
interface InLine { skuId: string; sku: string; name: string; invoiced: number; received: number; damaged: number }
interface Inward { id: string; number: string; status: 'EXPECTED' | 'RECEIVED' | 'REJECTED'; invoiceNo: string | null; invoiceDate: string | null; invoiceValue: number | null; supplier: string | null; transport: string | null; expectedOn: string | null; notes: string | null; lines: InLine[]; grnAt: string | null; grnByName: string | null; grnNotes: string | null; createdByName: string; createdAt: string }
interface OutLine { skuId: string; sku: string; name: string; qty: number; from: 'GOOD' | 'DAMAGED' }
interface Outward { id: string; number: string; kind: (typeof OUT_KINDS)[number]; channel: string | null; reference: string | null; transport: string | null; date: string; notes: string | null; lines: OutLine[]; createdByName: string }
interface Move { id: string; date: string; type: string; good: number; damaged: number; refNumber: string | null; note: string | null; byName: string; sku: string; name: string }

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-100 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const th = 'px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-4 py-3 text-sm text-gray-700 dark:text-violet-100';
const strong = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-violet-300/55';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (iso: string | null) => iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const n = (v: number) => v.toLocaleString('en-IN');
const int = (v: string) => { const x = Math.floor(Number(v)); return Number.isFinite(x) ? x : 0; };

async function api<T>(url: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await fetch(url, init ? { method: init.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) } : undefined);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.');
  return json.data as T;
}

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={cn(card, 'my-8 w-full p-5', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className={cn('text-base font-semibold', strong)}>{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ name, children, className }: { name: string; children: ReactNode; className?: string }) {
  return <label className={cn('block', className)}><span className={label}>{name}</span>{children}</label>;
}

/** Saves, shows the error or the success line, and tells the page to reload. */
function useSave(done: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await work(); toast.success(ok); done(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, run };
}

const Spin = ({ on }: { on: boolean }) => on ? <Loader2 className="h-4 w-4 animate-spin" /> : null;

function SkuDialog({ clientId, row, onClose, onSaved }: { clientId: string; row: SkuRow | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ sku: row?.sku ?? '', name: row?.name ?? '', barcode: row?.barcode ?? '', hsn: row?.hsn ?? '', unit: row?.unit ?? 'pcs', lowStock: row?.lowStock == null ? '' : String(row.lowStock), active: row?.active ?? true });
  const { busy, run } = useSave(() => { onSaved(); onClose(); });
  const body = { clientId, ...f, lowStock: f.lowStock === '' ? null : int(f.lowStock) };
  return (
    <Dialog title={row ? `Edit ${row.sku}` : 'New SKU'} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="SKU code"><input className={input} value={f.sku} disabled={!!row} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
        <Field name="Unit"><input className={input} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
        <Field name="Product name" className="sm:col-span-2"><input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field name="Barcode / EAN"><input className={input} value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></Field>
        <Field name="HSN"><input className={input} value={f.hsn} onChange={(e) => setF({ ...f, hsn: e.target.value })} /></Field>
        <Field name="Warn when good stock is at or below"><input className={input} type="number" min={0} value={f.lowStock} onChange={(e) => setF({ ...f, lowStock: e.target.value })} /></Field>
        {row && <label className={cn('flex items-center gap-2 self-end pb-2 text-sm', strong)}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="h-4 w-4 rounded border-gray-300 text-brand focus:ring-brand" /> Active</label>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className={ghost} onClick={onClose}>Cancel</button>
        <button className={primary} disabled={busy} onClick={() => run(() => row ? api(`/api/wms/skus/${row.id}`, { method: 'PATCH', body }) : api('/api/wms/skus', { method: 'POST', body }), row ? 'SKU updated.' : 'SKU added.')}><Spin on={busy} /> Save</button>
      </div>
    </Dialog>
  );
}

function AdjustDialog({ row, onClose, onSaved }: { row: SkuRow; onClose: () => void; onSaved: () => void }) {
  const fresh = row.good === 0 && row.damaged === 0;
  const [kind, setKind] = useState<'OPENING' | 'DAMAGE' | 'ADJUST'>(fresh ? 'OPENING' : 'DAMAGE');
  const [good, setGood] = useState(''), [damaged, setDamaged] = useState(''), [note, setNote] = useState(''), [date, setDate] = useState(today());
  const { busy, run } = useSave(() => { onSaved(); onClose(); });
  const help = kind === 'OPENING' ? 'The stock already in the warehouse when you start tracking this SKU here. Can be entered once.' : kind === 'DAMAGE' ? 'Moves units from good stock to damaged stock.' : 'After a physical count. Use a minus sign to reduce, for example -3.';
  return (
    <Dialog title={`Stock entry: ${row.sku}`} onClose={onClose}>
      <p className={cn('mb-3 text-sm', muted)}>{row.name}. On hand: {n(row.good)} good, {n(row.damaged)} damaged.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="What is this?"><select className={input} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="OPENING">Opening stock</option><option value="DAMAGE">Mark as damaged</option><option value="ADJUST">Stock correction</option></select></Field>
        <Field name="Date"><input className={input} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field name={kind === 'DAMAGE' ? 'Units damaged' : kind === 'ADJUST' ? 'Change in good stock' : 'Good units'}><input className={input} type="number" value={good} onChange={(e) => setGood(e.target.value)} /></Field>
        {kind !== 'DAMAGE' && <Field name={kind === 'ADJUST' ? 'Change in damaged stock' : 'Damaged units'}><input className={input} type="number" value={damaged} onChange={(e) => setDamaged(e.target.value)} /></Field>}
        <Field name={kind === 'ADJUST' ? 'Reason' : 'Note (optional)'} className="sm:col-span-2"><input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <p className={cn('mt-3 text-xs', muted)}>{help}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className={ghost} onClick={onClose}>Cancel</button>
        <button className={primary} disabled={busy} onClick={() => run(() => api('/api/wms/adjust', { method: 'POST', body: { clientId: row.clientId, skuId: row.id, kind, date, good: int(good), damaged: kind === 'DAMAGE' ? 0 : int(damaged), note } }), 'Stock updated.')}><Spin on={busy} /> Save</button>
      </div>
    </Dialog>
  );
}

/** Rows of SKU + quantity, shared by the inward and outward forms. */
function Lines<T extends { skuId: string; qty: string }>({ skus, lines, setLines, blank, extra, hint }: { skus: SkuRow[]; lines: T[]; setLines: (l: T[]) => void; blank: () => T; extra?: (l: T, set: (patch: Partial<T>) => void) => ReactNode; hint?: (s: SkuRow | undefined, l: T) => string }) {
  const patch = (i: number, p: Partial<T>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <div className="space-y-2">
      {lines.map((l, i) => {
        const s = skus.find((x) => x.id === l.skuId);
        return (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select className={cn(input, 'min-w-0 flex-1')} aria-label={`SKU on line ${i + 1}`} value={l.skuId} onChange={(e) => patch(i, { skuId: e.target.value } as Partial<T>)}>
              <option value="">Pick a SKU</option>
              {skus.filter((x) => x.active || x.id === l.skuId).map((x) => <option key={x.id} value={x.id}>{x.sku}: {x.name}</option>)}
            </select>
            {extra?.(l, (p) => patch(i, p))}
            <input className={cn(input, 'w-24')} type="number" min={1} placeholder="Qty" aria-label={`Quantity on line ${i + 1}`} value={l.qty} onChange={(e) => patch(i, { qty: e.target.value } as Partial<T>)} />
            <button className={ghost} aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            {hint && l.skuId && <span className={cn('w-full text-xs', muted)}>{hint(s, l)}</span>}
          </div>
        );
      })}
      <button className={ghost} onClick={() => setLines([...lines, blank()])}><Plus className="h-4 w-4" /> Add a line</button>
    </div>
  );
}

function InwardDialog({ clientId, skus, onClose, onSaved }: { clientId: string; skus: SkuRow[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ invoiceNo: '', invoiceDate: '', invoiceValue: '', supplier: '', transport: '', expectedOn: '', notes: '' });
  const [lines, setLines] = useState([{ skuId: '', qty: '' }]);
  const { busy, run } = useSave(() => { onSaved(); onClose(); });
  const body = { clientId, ...f, invoiceValue: f.invoiceValue === '' ? null : Number(f.invoiceValue), lines: lines.filter((l) => l.skuId).map((l) => ({ skuId: l.skuId, invoiced: int(l.qty) })) };
  return (
    <Dialog title="New inward (stock coming in)" onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field name="Invoice no."><input className={input} value={f.invoiceNo} onChange={(e) => setF({ ...f, invoiceNo: e.target.value })} /></Field>
        <Field name="Invoice date"><input className={input} type="date" value={f.invoiceDate} onChange={(e) => setF({ ...f, invoiceDate: e.target.value })} /></Field>
        <Field name="Invoice value (₹)"><input className={input} type="number" min={0} value={f.invoiceValue} onChange={(e) => setF({ ...f, invoiceValue: e.target.value })} /></Field>
        <Field name="Sent by"><input className={input} placeholder="Client, factory, return…" value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} /></Field>
        <Field name="Vehicle / LR / AWB"><input className={input} value={f.transport} onChange={(e) => setF({ ...f, transport: e.target.value })} /></Field>
        <Field name="Expected on"><input className={input} type="date" value={f.expectedOn} onChange={(e) => setF({ ...f, expectedOn: e.target.value })} /></Field>
      </div>
      <p className={cn(label, 'mt-4')}>SKUs and invoiced quantity</p>
      <Lines skus={skus} lines={lines} setLines={setLines} blank={() => ({ skuId: '', qty: '' })} />
      <Field name="Notes" className="mt-3"><input className={input} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <p className={cn('mt-3 text-xs', muted)}>Nothing is added to stock yet. Stock goes up when the warehouse counts the consignment and does the GRN.</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className={ghost} onClick={onClose}>Cancel</button>
        <button className={primary} disabled={busy} onClick={() => run(() => api('/api/wms/inwards', { method: 'POST', body }), 'Inward recorded.')}><Spin on={busy} /> Save inward</button>
      </div>
    </Dialog>
  );
}

function GrnDialog({ row, onClose, onSaved }: { row: Inward; onClose: () => void; onSaved: () => void }) {
  const [counts, setCounts] = useState(row.lines.map((l) => ({ skuId: l.skuId, received: String(l.invoiced), damaged: '0' })));
  const [date, setDate] = useState(today()), [notes, setNotes] = useState(''), [rejecting, setRejecting] = useState(false);
  const { busy, run } = useSave(() => { onSaved(); onClose(); });
  const set = (i: number, p: Partial<(typeof counts)[number]>) => setCounts(counts.map((c, j) => (j === i ? { ...c, ...p } : c)));
  return (
    <Dialog title={`GRN for ${row.number}`} onClose={onClose} wide>
      <p className={cn('mb-3 text-sm', muted)}>{row.invoiceNo ? `Invoice ${row.invoiceNo}. ` : ''}Enter what actually arrived. Damaged units are counted inside received and go to damaged stock.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px]">
          <thead><tr>{['SKU', 'Invoiced', 'Received', 'Of which damaged', 'Difference'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>{row.lines.map((l, i) => {
            const diff = int(counts[i].received) - l.invoiced;
            return (
              <tr key={l.skuId} className="border-t border-gray-100 dark:border-white/5">
                <td className={td}><span className={cn('font-medium', strong)}>{l.sku}</span><br /><span className={cn('text-xs', muted)}>{l.name}</span></td>
                <td className={cn(td, 'tabular-nums')}>{n(l.invoiced)}</td>
                <td className={td}><input className={cn(input, 'w-24')} type="number" min={0} aria-label={`Received ${l.sku}`} value={counts[i].received} onChange={(e) => set(i, { received: e.target.value })} /></td>
                <td className={td}><input className={cn(input, 'w-24')} type="number" min={0} aria-label={`Damaged ${l.sku}`} value={counts[i].damaged} onChange={(e) => set(i, { damaged: e.target.value })} /></td>
                <td className={cn(td, 'tabular-nums', diff < 0 ? 'text-red-600 dark:text-red-400' : diff > 0 ? 'text-amber-600 dark:text-amber-400' : '')}>{diff === 0 ? 'Matches' : diff < 0 ? `${n(-diff)} short` : `${n(diff)} extra`}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field name="Received on"><input className={input} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field name={rejecting ? 'Why is it rejected?' : 'GRN notes'} className="sm:col-span-2"><input className={input} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        {rejecting
          ? <button className={cn(ghost, 'text-red-600 dark:text-red-400')} disabled={busy} onClick={() => run(() => api(`/api/wms/inwards/${row.id}`, { method: 'PATCH', body: { action: 'reject', notes } }), 'Inward rejected. Stock was not changed.')}><Spin on={busy} /> Confirm rejection</button>
          : <button className={ghost} onClick={() => setRejecting(true)}>Reject the consignment</button>}
        <div className="flex gap-2">
          <button className={ghost} onClick={onClose}>Cancel</button>
          {!rejecting && <button className={primary} disabled={busy} onClick={() => run(() => api(`/api/wms/inwards/${row.id}`, { method: 'PATCH', body: { action: 'grn', date, notes, lines: counts.map((c) => ({ skuId: c.skuId, received: int(c.received), damaged: int(c.damaged) })) } }), 'GRN done. Stock is updated.')}><Spin on={busy} /> Complete GRN</button>}
        </div>
      </div>
    </Dialog>
  );
}

function OutwardDialog({ clientId, skus, onClose, onSaved }: { clientId: string; skus: SkuRow[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ kind: 'DISPATCH' as (typeof OUT_KINDS)[number], channel: '', reference: '', transport: '', date: today(), notes: '' });
  const [lines, setLines] = useState([{ skuId: '', qty: '', from: 'GOOD' as 'GOOD' | 'DAMAGED' }]);
  const { busy, run } = useSave(() => { onSaved(); onClose(); });
  const body = { clientId, ...f, lines: lines.filter((l) => l.skuId).map((l) => ({ skuId: l.skuId, qty: int(l.qty), from: l.from })) };
  return (
    <Dialog title="New outward (stock going out)" onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field name="Type"><select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as typeof f.kind })}>{OUT_KINDS.map((k) => <option key={k} value={k}>{OUT_LABEL[k]}</option>)}</select></Field>
        <Field name="Date"><input className={input} type="date" value={f.date} max={today()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field name="Channel"><input className={input} list="wms-channels" placeholder="D2C website, Amazon FBA…" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} /></Field>
        <datalist id="wms-channels">{['D2C website', 'Amazon FBA', 'Amazon Easy Ship', 'Flipkart', 'Blinkit', 'Zepto', 'Swiggy Instamart', 'BigBasket', 'Noon', 'B2B order'].map((c) => <option key={c} value={c} />)}</datalist>
        <Field name="Order / invoice / appointment no."><input className={input} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field name="Courier and AWB / vehicle" className="sm:col-span-2"><input className={input} value={f.transport} onChange={(e) => setF({ ...f, transport: e.target.value })} /></Field>
      </div>
      <p className={cn(label, 'mt-4')}>SKUs and quantity</p>
      <Lines skus={skus} lines={lines} setLines={setLines} blank={() => ({ skuId: '', qty: '', from: 'GOOD' as const })}
        extra={(l, set) => <select className={cn(input, 'w-32')} aria-label="Taken from" value={l.from} onChange={(e) => set({ from: e.target.value as 'GOOD' | 'DAMAGED' })}><option value="GOOD">Good stock</option><option value="DAMAGED">Damaged</option></select>}
        hint={(s, l) => s ? `On hand: ${n(l.from === 'GOOD' ? s.good : s.damaged)} ${l.from === 'GOOD' ? 'good' : 'damaged'}` : ''} />
      <Field name="Notes" className="mt-3"><input className={input} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="mt-5 flex justify-end gap-2">
        <button className={ghost} onClick={onClose}>Cancel</button>
        <button className={primary} disabled={busy} onClick={() => run(() => api('/api/wms/outwards', { method: 'POST', body }), 'Outward recorded. Stock is updated.')}><Spin on={busy} /> Save outward</button>
      </div>
    </Dialog>
  );
}

const TABS = ['Stock', 'Inward', 'Outward', 'Ledger'] as const;
const IN_STATUS: Record<Inward['status'], { text: string; cls: string }> = {
  EXPECTED: { text: 'Awaiting GRN', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  RECEIVED: { text: 'Received', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  REJECTED: { text: 'Rejected', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};
const Empty = ({ children }: { children: ReactNode }) => <div className={cn('rounded-xl border border-dashed border-gray-200 p-8 text-center text-sm dark:border-white/10', muted)}>{children}</div>;
const signed = (v: number) => v === 0 ? '' : v > 0 ? `+${n(v)}` : `−${n(-v)}`;

export default function WarehousePage() {
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [denied, setDenied] = useState('');
  const [clientId, setClientId] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number]>('Stock');
  const [skus, setSkus] = useState<SkuRow[]>([]), [inwards, setInwards] = useState<Inward[]>([]), [outwards, setOutwards] = useState<Outward[]>([]), [moves, setMoves] = useState<Move[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'sku'; row: SkuRow | null } | { kind: 'adjust'; row: SkuRow } | { kind: 'inward' } | { kind: 'grn'; row: Inward } | { kind: 'outward' } | null>(null);

  useEffect(() => {
    api<ClientRow[]>('/api/wms/clients').then((c) => { setClients(c); setClientId((cur) => cur || c.find((x) => x.skus > 0)?.id || ''); }).catch((e) => setDenied((e as Error).message));
  }, []);

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    try {
      const q = `?clientId=${encodeURIComponent(clientId)}`;
      const [s, i, o, m] = await Promise.all([api<SkuRow[]>(`/api/wms/stock${q}`), api<Inward[]>(`/api/wms/inwards${q}`), api<Outward[]>(`/api/wms/outwards${q}`), api<Move[]>(`/api/wms/ledger${q}`)]);
      setSkus(s); setInwards(i); setOutwards(o); setMoves(m);
    } catch (e) { toast.error((e as Error).message); } finally { setLoading(false); }
  }, [clientId]);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => ({
    skus: skus.filter((s) => s.active).length, good: skus.reduce((t, s) => t + s.good, 0), damaged: skus.reduce((t, s) => t + s.damaged, 0),
    low: skus.filter((s) => s.low).length, awaiting: inwards.filter((i) => i.status === 'EXPECTED').length,
  }), [skus, inwards]);

  if (denied) return <div className="p-6"><Empty>{denied}</Empty></div>;
  const client = clients?.find((c) => c.id === clientId);

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <a href="/wms/pool" className={cn(card, 'flex flex-wrap items-center justify-between gap-2 p-4 hover:border-brand')}>
        <span><span className={cn('block text-sm font-semibold', strong)}>Jins · Nibit · Brandex</span><span className={cn('text-sm', muted)}>Shared stock split by platform, shipment plans and delivery GRNs.</span></span>
        <span className="text-sm font-medium text-brand dark:text-violet-200">Open →</span>
      </a>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className={cn('text-xl font-semibold', strong)}>Warehouse</h1>
          <p className={cn('text-sm', muted)}>Stock kept for each client: what came in, what went out, and what is on hand.</p>
        </div>
        <Field name="Client" className="w-full sm:w-72">
          <select className={input} value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={!clients}>
            <option value="">{clients ? 'Pick a client' : 'Loading…'}</option>
            {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.skus ? ` (${c.skus} SKUs)` : ''}</option>)}
          </select>
        </Field>
      </div>

      {!clientId ? <Empty>Pick a client to see their stock. A client with no SKUs yet starts empty: add their SKUs, then enter the opening stock.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[['Active SKUs', totals.skus], ['Good units', totals.good], ['Damaged units', totals.damaged], ['Low on stock', totals.low], ['Awaiting GRN', totals.awaiting]].map(([name, value]) => (
              <div key={name as string} className={cn(card, 'p-4')}>
                <p className={cn('text-xs uppercase tracking-wide', muted)}>{name}</p>
                <p className={cn('mt-1 text-2xl font-semibold tabular-nums', strong)}>{n(value as number)}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 rounded-lg bg-gray-100 p-1 dark:bg-white/5" role="tablist">
              {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn('rounded-md px-3 py-1.5 text-sm', tab === t ? 'bg-white font-medium text-gray-900 shadow-sm dark:bg-surface-dark-3 dark:text-white' : muted)}>{t}</button>)}
            </div>
            <div className="flex flex-wrap gap-2">
              {loading && <Loader2 className={cn('h-5 w-5 animate-spin self-center', muted)} />}
              <button className={ghost} onClick={() => setDialog({ kind: 'sku', row: null })}><PackagePlus className="h-4 w-4" /> New SKU</button>
              <button className={ghost} disabled={!skus.length} onClick={() => setDialog({ kind: 'inward' })}><ArrowDownToLine className="h-4 w-4" /> New inward</button>
              <button className={primary} disabled={!skus.length} onClick={() => setDialog({ kind: 'outward' })}><ArrowUpFromLine className="h-4 w-4" /> New outward</button>
            </div>
          </div>

          {tab === 'Stock' && (!skus.length ? <Empty>No SKUs for {client?.name} yet. Add the first one with “New SKU”.</Empty> : (
            <div className={cn(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[720px]">
                <thead><tr>{['SKU', 'Product', 'Good', 'Damaged', 'Coming in', ''].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>{skus.map((s) => (
                  <tr key={s.id} className={cn('border-t border-gray-100 dark:border-white/5', !s.active && 'opacity-50')}>
                    <td className={cn(td, 'font-medium', strong)}>{s.sku}{!s.active && <span className={cn('ml-2 text-xs font-normal', muted)}>inactive</span>}</td>
                    <td className={td}>{s.name}</td>
                    <td className={cn(td, 'tabular-nums')}><span className={strong}>{n(s.good)}</span> {s.unit}{s.low && <span className="ml-2 inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3.5 w-3.5" /> Low</span>}</td>
                    <td className={cn(td, 'tabular-nums')}>{n(s.damaged)}</td>
                    <td className={cn(td, 'tabular-nums')}>{s.incoming ? n(s.incoming) : ''}</td>
                    <td className={cn(td, 'text-right')}>
                      <div className="flex justify-end gap-2">
                        <button className={ghost} onClick={() => setDialog({ kind: 'adjust', row: s })}>Stock entry</button>
                        <button className={ghost} aria-label={`Edit ${s.sku}`} onClick={() => setDialog({ kind: 'sku', row: s })}><Pencil className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}

          {tab === 'Inward' && (!inwards.length ? <Empty>No inwards yet. Record stock that is on its way with “New inward”, then do the GRN when it arrives.</Empty> : (
            <div className={cn(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[760px]">
                <thead><tr>{['Inward / GRN', 'Invoice', 'SKUs', 'Invoiced', 'Received', 'Status', ''].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>{inwards.map((r) => {
                  const invoiced = r.lines.reduce((t, l) => t + l.invoiced, 0), received = r.lines.reduce((t, l) => t + l.received, 0), damaged = r.lines.reduce((t, l) => t + l.damaged, 0);
                  return (
                    <tr key={r.id} className="border-t border-gray-100 align-top dark:border-white/5">
                      <td className={td}><span className={cn('font-medium', strong)}>{r.number}</span><br /><span className={cn('text-xs', muted)}>{day(r.createdAt)} by {r.createdByName}</span></td>
                      <td className={td}>{r.invoiceNo ?? ''}{r.invoiceDate && <><br /><span className={cn('text-xs', muted)}>{day(r.invoiceDate)}{r.invoiceValue != null ? ` · ₹${n(r.invoiceValue)}` : ''}</span></>}</td>
                      <td className={td}>{r.lines.map((l) => l.sku).join(', ')}</td>
                      <td className={cn(td, 'tabular-nums')}>{n(invoiced)}</td>
                      <td className={cn(td, 'tabular-nums')}>{r.status === 'RECEIVED' ? <>{n(received)}{damaged > 0 && <span className={cn('text-xs', muted)}> ({n(damaged)} damaged)</span>}</> : ''}</td>
                      <td className={td}><span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', IN_STATUS[r.status].cls)}>{IN_STATUS[r.status].text}</span>{r.grnAt && <><br /><span className={cn('text-xs', muted)}>{day(r.grnAt)} by {r.grnByName}</span></>}{r.grnNotes && <><br /><span className={cn('text-xs', muted)}>{r.grnNotes}</span></>}</td>
                      <td className={cn(td, 'text-right')}>{r.status === 'EXPECTED' && <button className={primary} onClick={() => setDialog({ kind: 'grn', row: r })}>Do GRN</button>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          ))}

          {tab === 'Outward' && (!outwards.length ? <Empty>No stock has gone out yet. Record a dispatch with “New outward”.</Empty> : (
            <div className={cn(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[720px]">
                <thead><tr>{['Outward', 'Type', 'Channel / reference', 'Items', 'Units'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>{outwards.map((r) => (
                  <tr key={r.id} className="border-t border-gray-100 align-top dark:border-white/5">
                    <td className={td}><span className={cn('font-medium', strong)}>{r.number}</span><br /><span className={cn('text-xs', muted)}>{day(r.date)} by {r.createdByName}</span></td>
                    <td className={td}>{OUT_LABEL[r.kind] ?? r.kind}</td>
                    <td className={td}>{[r.channel, r.reference].filter(Boolean).join(' · ')}{r.transport && <><br /><span className={cn('text-xs', muted)}>{r.transport}</span></>}</td>
                    <td className={td}>{r.lines.map((l) => `${l.sku} × ${n(l.qty)}${l.from === 'DAMAGED' ? ' (damaged)' : ''}`).join(', ')}</td>
                    <td className={cn(td, 'tabular-nums')}>{n(r.lines.reduce((t, l) => t + l.qty, 0))}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}

          {tab === 'Ledger' && (!moves.length ? <Empty>The ledger lists every stock movement. Nothing has moved yet.</Empty> : (
            <div className={cn(card, 'overflow-x-auto')}>
              <table className="w-full min-w-[720px]">
                <thead><tr>{['Date', 'SKU', 'Movement', 'Good', 'Damaged', 'Reference', 'By'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                <tbody>{moves.map((m) => (
                  <tr key={m.id} className="border-t border-gray-100 dark:border-white/5">
                    <td className={td}>{day(m.date)}</td>
                    <td className={cn(td, 'font-medium', strong)}>{m.sku}</td>
                    <td className={td}>{MOVE_LABEL[m.type] ?? m.type}</td>
                    <td className={cn(td, 'tabular-nums', m.good < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400')}>{signed(m.good)}</td>
                    <td className={cn(td, 'tabular-nums')}>{signed(m.damaged)}</td>
                    <td className={td}>{[m.refNumber, m.note].filter(Boolean).join(' · ')}</td>
                    <td className={td}>{m.byName}</td>
                  </tr>
                ))}</tbody>
              </table>
              {moves.length >= 500 && <p className={cn('px-4 py-2 text-xs', muted)}>Showing the latest 500 movements.</p>}
            </div>
          ))}
        </>
      )}

      {dialog?.kind === 'sku' && <SkuDialog clientId={clientId} row={dialog.row} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === 'adjust' && <AdjustDialog row={dialog.row} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === 'inward' && <InwardDialog clientId={clientId} skus={skus} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === 'grn' && <GrnDialog row={dialog.row} onClose={() => setDialog(null)} onSaved={load} />}
      {dialog?.kind === 'outward' && <OutwardDialog clientId={clientId} skus={skus} onClose={() => setDialog(null)} onSaved={load} />}
    </div>
  );
}
