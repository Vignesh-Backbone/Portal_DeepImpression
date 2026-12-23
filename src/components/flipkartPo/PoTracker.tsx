'use client';

/**
 * Marketplace POs (Flipkart Minutes and Blinkit): from the PO to the payment. Waseem's team and admins, Afaq by name. Rules: src/lib/flipkartPo/rules.ts.
 * With `client` it is that client's tab on its own page (/clients/[id]?tab=pos) and shows only its POs; without, every PO:
 * as a page of its own (/flipkart-pos), or `inline` as the Marketplace POs section of the Command Centre (/command-centre?view=pos).
 */
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, Download, Eye, FileText, Loader2, MailSearch, Plus, Send, Trash2, Upload, Users, X } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import {
  PLATFORMS, PLATFORM_KEYS, STAGES, STAGE_LABEL, WASEEM, byMonth, clientFor, daysLate, dueDate, escalationMail, moneyOf, platformOf, stageOf, summary, type Platform, type PoFacts, type PoLine, type Stage,
} from '@/lib/flipkartPo/rules';

interface Po extends PoFacts {
  id: string; poNo: string; poDate: string; expiryDate: string | null; brandName: string; clientId: string | null; location: string | null; units: number | null; lines: PoLine[]; paymentDays: number;
  escalation: { at: string; by: string; to: string[]; count: number } | null; files: { kind: string; fileId: string; name: string; at: string; by: string }[];
  log: { at: string; by: string; text: string }[]; notes: string | null; source: 'MANUAL' | 'MAIL' | 'UPLOAD'; cancelReason: string | null;
}
interface PoSettings { contacts: string[]; autoEscalate: boolean; updatedByName: string | null }
/** The client whose page the tracker sits on. */
type Of = { id: string; name: string };
interface Data { pos: Po[]; settings: PoSettings; brands: string[]; clients: { id: string; name: string }[]; mail: { connected: boolean; last: { at: string; read: number; added: number; errors: number } | null } }

const input = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand dark:border-violet-900/40 dark:bg-surface-dark-3 dark:text-white';
const label = 'mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const card = 'rounded-xl border border-gray-200 bg-white dark:border-violet-900/40 dark:bg-surface-dark-3';
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55';
const td = 'px-3 py-2 text-sm text-gray-700 dark:text-gray-100';
const strong = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-violet-300/55';
const TONE: Record<Stage, string> = {
  CHECK: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-300', DELIVERY: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  GRN: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', PAYMENT: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
  DUE: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', ESCALATE: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300', ESCALATED: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  PAID: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300', CANCELLED: 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
};

/** Today in India, the day the server works with. */
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const day = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const rs = (v: number | null | undefined) => v == null ? '' : `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const nul = (v: string) => (v.trim() ? v.trim() : null);
const numOr = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

async function api<T>(url: string, init?: { method: string; body: unknown }): Promise<T> {
  const form = init?.body instanceof FormData;
  const res = await fetch(url, init ? { method: init.method, headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ? (init.body as FormData) : JSON.stringify(init.body) } : undefined);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Something went wrong. Try again.');
  return json.data as T;
}

function Dialog({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className={cn(card, 'my-8 w-full p-5', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className={cn('text-base font-semibold', strong)}>{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
const Field = ({ l, children, className }: { l: string; children: ReactNode; className?: string }) => <label className={cn('block', className)}><span className={label}>{l}</span>{children}</label>;
const Chip = ({ s }: { s: Stage }) => <span className={cn('inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', TONE[s])}>{STAGE_LABEL[s]}</span>;

export function PoTracker({ client, inline }: { client?: Of; inline?: boolean }) { return <Suspense><FlipkartPos client={client} inline={inline} /></Suspense>; }

function FlipkartPos({ client, inline }: { client?: Of; inline?: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get('po'));
  const [dialog, setDialog] = useState<'new' | 'contacts' | null>(null);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const load = useCallback(async () => {
    try { setData(await api<Data>('/api/flipkart-pos')); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setOpenId(null), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const scan = async () => {
    setScanning(true);
    try {
      const r = await api<{ read: number; added: string[]; known: number; errors: string[] }>('/api/flipkart-pos/scan', { method: 'POST', body: {} });
      if (r.added.length) toast.success(`${r.added.length} new PO${r.added.length === 1 ? '' : 's'}: ${r.added.join(', ')}`); else toast.info('No new PO in the mails.');
      if (r.errors.length) toast.error(`Could not read: ${r.errors.join(', ')}. It will be tried again.`);
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not check the mail.'); }
    setScanning(false);
  };

  // "Upload PO": Desk reads the PO files and adds each PO to be checked; nothing is typed in
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    const fd = new FormData();
    for (const f of Array.from(list)) fd.append('file', f);
    if (client) fd.set('clientId', client.id);
    setReading(true);
    try {
      const r = await api<{ added: Po[]; known: string[] }>('/api/flipkart-pos/upload', { method: 'POST', body: fd });
      if (r.added.length) { toast.success(`${r.added.length} PO${r.added.length === 1 ? '' : 's'} added: ${r.added.map((p) => p.poNo).join(', ')}. Check ${r.added.length === 1 ? 'it' : 'each'} against the file.`); await load(); setOpenId(r.added[0].id); }
      if (r.known.length) toast.info(`Already in the tracker: ${r.known.join(', ')}`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not read the file.'); }
    setReading(false);
  };

  if (err) return <div className="p-6"><p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{err}</p></div>;
  if (!data) return <div className="flex items-center gap-2 p-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading POs…</div>;
  const upsert = (p: Po) => setData((d) => d && { ...d, pos: d.pos.some((x) => x.id === p.id) ? d.pos.map((x) => (x.id === p.id ? p : x)) : [p, ...d.pos] });
  const open = data.pos.find((p) => p.id === openId);
  const pos = client ? data.pos.filter((p) => p.clientId === client.id) : data.pos;
  const unlinked = client ? data.pos.filter((p) => !p.clientId).length : 0;
  const inside = !!client || !!inline, Title = inside ? 'h2' : 'h1';   // inside another page: that page has the h1 and the padding
  return (
    <div className={cn('space-y-5', !inside && 'p-4 md:p-6')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title className={cn(inside ? 'text-base' : 'text-xl', 'font-semibold', strong)}>Marketplace POs</Title>
          <p className={cn('text-sm', muted)}>
            Flipkart Minutes and Blinkit. PO → delivery date → GRN and slip → payment due 30 days after the GRN → paid, or escalated.{' '}
            {data.mail.connected ? data.mail.last ? `Mail last checked ${when(data.mail.last.at)}${data.mail.last.errors ? `, ${data.mail.last.errors} could not be read` : ''}.` : 'Mail not checked yet.' : 'The info@ mailbox is not connected: add POs by hand.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={ghost} onClick={() => setDialog('contacts')}><Users className="h-4 w-4" /> Escalation contacts</button>
          <button className={ghost} onClick={() => void scan()} disabled={scanning || !data.mail.connected}>{scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailSearch className="h-4 w-4" />} Check mail now</button>
          <button className={ghost} onClick={() => setDialog('new')}><Plus className="h-4 w-4" /> Add by hand</button>
          <label className={cn(primary, 'cursor-pointer', reading && 'pointer-events-none opacity-50')}>{reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {reading ? 'Reading the PO…' : 'Upload PO'}
            <input type="file" multiple accept=".pdf,.xlsx,.xls,.csv" className="sr-only" disabled={reading} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
      </div>
      {unlinked > 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{unlinked} PO{unlinked === 1 ? ' is' : 's are'} not linked to any client, so {unlinked === 1 ? 'it is' : 'they are'} not in this list. <a className="font-medium underline" href="/flipkart-pos">Open all POs</a> and pick the client on {unlinked === 1 ? 'it' : 'each'}.</p>}
      {!pos.length && (
        <div className={cn(card, 'p-5')}>
          <p className={cn('text-sm font-semibold', strong)}>No PO{client ? ` for ${client.name}` : ''} yet. This is how each one moves:</p>
          <ol className="mt-3 grid gap-3 text-sm sm:grid-cols-4">
            {[['Upload the PO', 'Press Upload PO and pick the PDF or Excel the marketplace sent. Desk reads the number, dates, value and products.'], ['Delivery date', 'Open the PO, check it against the file and add the date it is delivered.'], ['GRN and slip', 'When the marketplace receives the goods, add the GRN date, number and value, and upload the slip.'], ['Payment', 'Desk works out the due date. Record each payment as it comes; a late one is flagged and escalated.']].map(([t, d], i) => (
              <li key={t} className="rounded-lg border border-gray-200 p-3 dark:border-white/10"><span className="mb-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-xs font-semibold text-white">{i + 1}</span><span className={cn('block font-medium', strong)}>{t}</span><span className={cn('block', muted)}>{d}</span></li>
            ))}
          </ol>
          <p className={cn('mt-3 text-sm', muted)}>The client sees every checked PO, its GRN and its payments on the Orders page of its own login.</p>
        </div>
      )}
      <Board pos={pos} clients={data.clients} onOpen={setOpenId} of={client} />
      {dialog === 'new' && <Dialog title="Add a PO" onClose={closeDialog}><PoForm of={client} brands={data.brands} clients={data.clients} onSaved={(p) => { upsert(p); setDialog(null); setOpenId(p.id); }} /></Dialog>}
      {dialog === 'contacts' && <Contacts s={data.settings} onClose={closeDialog} onSaved={(settings) => { setData({ ...data, settings }); setDialog(null); }} />}
      {open && <PoView key={open.id} p={open} brands={data.brands} clients={data.clients} contacts={data.settings.contacts} onClose={close} onChange={upsert} onStale={load} />}
    </div>
  );
}

// ── Dashboard and list ───────────────────────────────────────────────────────

/** What the team does next on a PO at each stage: the button on its row. */
const NEXT: Partial<Record<Stage, string>> = { CHECK: 'Check the PO', DELIVERY: 'Add delivery date', GRN: 'Add GRN and slip', PAYMENT: 'Record payment', DUE: 'Record payment', ESCALATE: 'Escalate', ESCALATED: 'Record payment' };
const FILTERS: Record<string, Stage[]> = { DELIVERY: ['CHECK', 'DELIVERY'], GRN: ['GRN'], OWED: ['PAYMENT', 'DUE', 'ESCALATE', 'ESCALATED'], LATE: ['DUE', 'ESCALATE', 'ESCALATED'] };

function Board({ pos, clients, onOpen, of }: { pos: Po[]; clients: Data['clients']; onOpen: (id: string) => void; of?: Of }) {
  const [filter, setFilter] = useState('OPEN');
  // ?brand=Shrikrishna Sweets opens the page on one brand
  const fromLink = useSearchParams().get('brand') ?? '';
  const [brand, setBrand] = useState(of ? '' : fromLink);
  const [q, setQ] = useState('');
  const [platform, setPlatform] = useState('');
  const now = today();
  const mine = useMemo(() => pos.filter((p) => (!brand || p.brandName === brand) && (!platform || platformOf(p.platform) === platform)), [pos, brand, platform]);
  const s = summary(mine, now), months = byMonth(mine);
  const clientIds = [...new Set(mine.map((p) => p.clientId))], client = of ?? (brand && clientIds.length === 1 ? clients.find((c) => c.id === clientIds[0]) : undefined);
  const shown = mine.filter((p) => {
    const st = stageOf(p, now);
    const inStage = filter === 'ALL' ? true : filter === 'OPEN' ? st !== 'PAID' && st !== 'CANCELLED' : FILTERS[filter] ? FILTERS[filter].includes(st) : st === filter;
    return inStage && `${p.poNo} ${p.brandName} ${p.location ?? ''}`.toLowerCase().includes(q.trim().toLowerCase());
  }).sort((a, b) => STAGES.indexOf(stageOf(a, now)) >= 7 || STAGES.indexOf(stageOf(b, now)) >= 7 ? b.poDate.localeCompare(a.poDate) : (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.poDate.localeCompare(b.poDate));
  const tiles = [
    { k: 'OPEN', l: 'Open POs', v: String(s.open), n: rs(s.openValue) },
    { k: 'DELIVERY', l: 'Step 1 · Delivery date needed', v: String(s.delivery), n: 'check, then add the date' },
    { k: 'GRN', l: 'Step 2 · Waiting for GRN', v: String(s.grn), n: 'GRN date and slip' },
    { k: 'OWED', l: 'Step 3 · Payment pending', v: rs(s.outstanding), n: s.dueSoon ? `${rs(s.dueSoon)} due in 7 days` : 'nothing due in 7 days' },
    { k: 'LATE', l: 'Overdue', v: rs(s.overdue), n: `${s.overdueCount} PO${s.overdueCount === 1 ? '' : 's'}`, bad: s.overdue > 0 },
    { k: 'PAID', l: 'Step 4 · Paid this month', v: rs(s.received), n: 'all POs' },
  ];
  const csv = () => {
    const cell = (v: unknown) => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    const rows = [['Marketplace', 'PO', 'Brand', 'PO date', 'Deliver to', 'PO value', 'Delivery date', 'GRN date', 'GRN no', 'GRN value', 'Due on', 'Received', 'Payments', 'Pending', 'Days late', 'Status'],
      ...shown.map((p) => { const m = moneyOf(p); return [PLATFORMS[platformOf(p.platform)].name, p.poNo, p.brandName, p.poDate, p.location, p.value, p.deliveryDate, p.grn?.date, p.grn?.no, p.grn?.value, p.dueOn, m.paid, p.receipts.map((r) => `${r.amount} on ${r.date}`).join('; '), m.outstanding, m.outstanding ? daysLate(p.dueOn, now) : 0, STAGE_LABEL[stageOf(p, now)]]; })];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = `marketplace-pos-${now}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t) => (
          <button key={t.k} onClick={() => setFilter(t.k)} aria-pressed={filter === t.k} className={cn(card, 'p-4 text-left hover:border-brand', filter === t.k && 'border-brand ring-1 ring-brand')}>
            <span className={cn('block text-xs', muted)}>{t.l}</span>
            <span className={cn('mt-1 block text-xl font-semibold tabular-nums', t.bad ? 'text-red-600 dark:text-red-400' : strong)}>{t.v}</span>
            <span className={cn('block text-xs', muted)}>{t.n}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(input, 'max-w-56')} placeholder="PO, brand or warehouse" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={cn(input, 'max-w-44')} aria-label="Marketplace" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="">All marketplaces</option>{PLATFORM_KEYS.map((k) => <option key={k} value={k}>{PLATFORMS[k].name}</option>)}
        </select>
        {!of && <select className={cn(input, 'max-w-52')} aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)}>
          <option value="">All brands</option>{[...new Set([...pos.map((p) => p.brandName), ...(brand ? [brand] : [])])].sort().map((b) => <option key={b}>{b}</option>)}
        </select>}
        <select className={cn(input, 'max-w-52')} aria-label="Status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="OPEN">All open</option><option value="ALL">Everything</option>
          {FILTERS[filter] && !(filter in STAGE_LABEL) && <option value={filter}>{filter === 'OWED' ? 'Payment pending' : 'Overdue'}</option>}
          {STAGES.map((x) => <option key={x} value={x}>{x === 'DELIVERY' ? 'Check / delivery date needed' : STAGE_LABEL[x]}</option>)}
        </select>
        {client && <a className={cn(ghost, 'ml-auto')} href={`/client/orders?as=${encodeURIComponent(client.id)}`} target="_blank" rel="noopener"><Eye className="h-4 w-4" /> What {client.name} sees</a>}
        <button className={cn(ghost, !client && 'ml-auto')} onClick={csv} disabled={!shown.length}><Download className="h-4 w-4" /> CSV</button>
      </div>
      <div className={cn(card, 'overflow-x-auto')}>
        <table className="w-full min-w-[1180px]">
          <thead><tr>{['PO', 'Brand', 'PO value', 'Delivery', 'GRN', 'GRN value', 'Due on', 'Received', 'Pending', 'Status', 'Next step'].map((h) => <th key={h} className={cn(th, /value|Pending/.test(h) && 'text-right')}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((p) => {
              const st = stageOf(p, now), m = moneyOf(p), late = m.outstanding ? daysLate(p.dueOn, now) : 0;
              return (
                <tr key={p.id} onClick={() => onOpen(p.id)} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-white/5 dark:hover:bg-white/5">
                  <td className={td}><button className={cn('font-medium', strong)} onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{p.poNo}</button><span className={cn('block whitespace-nowrap text-xs', muted)}>{PLATFORMS[platformOf(p.platform)].short} · {day(p.poDate)}</span></td>
                  <td className={td}>{p.brandName}<span className={cn('block max-w-56 truncate text-xs', muted)}>{p.location}</span></td>
                  <td className={cn(td, 'text-right tabular-nums')}>{rs(p.value)}</td>
                  <td className={td}>{day(p.deliveryDate) || <span className={muted}>Not set</span>}</td>
                  <td className={td}>{day(p.grn?.date)}{p.grn?.no && <span className={cn('block text-xs', muted)}>{p.grn.no}</span>}</td>
                  <td className={cn(td, 'text-right tabular-nums')}>{rs(p.grn?.value)}</td>
                  <td className={td}>{day(p.dueOn)}{late > 0 && <span className="block text-xs text-red-600 dark:text-red-400">{late} day{late === 1 ? '' : 's'} late</span>}</td>
                  <td className={td}>{p.receipts.map((r) => <span key={r.id} className="block whitespace-nowrap tabular-nums">{rs(r.amount)} <span className={muted}>on {day(r.date)}</span></span>)}{m.deducted > 1 && <span className="block text-xs text-amber-700 dark:text-amber-300">{rs(m.deducted)} deducted</span>}</td>
                  <td className={cn(td, 'text-right tabular-nums')}>{p.grn ? rs(m.outstanding) : ''}</td>
                  <td className={td}><Chip s={st} /></td>
                  <td className={td}>{NEXT[st] && <button className={cn(st === 'CHECK' || st === 'ESCALATE' ? primary : ghost, 'whitespace-nowrap px-2.5 py-1 text-xs')} onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{NEXT[st]}</button>}</td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={11} className={cn(td, 'py-8 text-center', muted)}>{pos.length ? 'No PO matches.' : 'No PO yet. Upload one, or check the mail.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {months.length > 0 && (
        <div className={cn(card, 'overflow-x-auto')}>
          <h2 className={cn('px-3 pt-3 text-sm font-semibold', strong)}>By month of PO</h2>
          <table className="w-full min-w-[640px]">
            <thead><tr>{['Month', 'POs', 'Ordered', 'Received by the marketplace (GRN)', 'Paid', 'Pending'].map((h, i) => <th key={h} className={cn(th, i > 0 && 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>{months.map((r) => (
              <tr key={r.month} className="border-t border-gray-100 dark:border-white/5">
                <td className={td}>{new Date(`${r.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
                {[r.pos, rs(r.ordered), rs(r.grn), rs(r.paid), rs(r.outstanding)].map((v, i) => <td key={i} className={cn(td, 'text-right tabular-nums')}>{v}</td>)}
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── Adding and correcting a PO ───────────────────────────────────────────────

function PoForm({ p, brands, clients, onSaved, of }: { p?: Po; brands: string[]; clients: Data['clients']; onSaved: (p: Po) => void; of?: Of }) {
  // the client is found from the brand name until the person picks one
  const [picked, setPicked] = useState<string | null | undefined>(p ? p.clientId : of?.id);
  const [f, setF] = useState({ platform: p ? platformOf(p.platform) : '', paymentDays: p ? String(p.paymentDays) : '', poNo: p?.poNo ?? '', poDate: p?.poDate ?? today(), expiryDate: p?.expiryDate ?? '', brandName: p?.brandName ?? of?.name ?? '', location: p?.location ?? '', value: p?.value != null ? String(p.value) : '', units: p?.units != null ? String(p.units) : '', notes: p?.notes ?? '', deliveryDate: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const clientId = picked !== undefined ? picked : clientFor(f.brandName, clients);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const body = { platform: f.platform, paymentDays: numOr(f.paymentDays) ?? undefined, poNo: f.poNo, poDate: f.poDate, expiryDate: nul(f.expiryDate), brandName: f.brandName, clientId, location: nul(f.location), value: numOr(f.value), units: numOr(f.units), notes: nul(f.notes) };
    try {
      let saved = p ? await api<Po>(`/api/flipkart-pos/${p.id}`, { method: 'PATCH', body: { action: 'edit', ...body } }) : await api<Po>('/api/flipkart-pos', { method: 'POST', body: { ...body, deliveryDate: nul(f.deliveryDate) } });
      if (file) {
        const fd = new FormData(); fd.set('kind', 'PO'); fd.set('file', file);
        try { saved = await api<Po>(`/api/flipkart-pos/${saved.id}/files`, { method: 'POST', body: fd }); } catch (x) { toast.error(`The PO is saved, but the file is not: ${(x as Error).message}`); }
      }
      toast.success('Saved'); onSaved(saved);
    } catch (x) { toast.error((x as Error).message); setBusy(false); }
  };
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <Field l="Marketplace"><select required className={input} value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value, paymentDays: String(PLATFORMS[e.target.value as Platform]?.days ?? '') })}>{!p && <option value="">Choose</option>}{PLATFORM_KEYS.map((k) => <option key={k} value={k}>{PLATFORMS[k].name}</option>)}</select></Field>
      <Field l="Payment days after the GRN"><input required type="number" min="1" max="180" step="1" className={input} value={f.paymentDays} onChange={set('paymentDays')} /></Field>
      <Field l="PO number"><input required className={input} value={f.poNo} onChange={set('poNo')} /></Field>
      <Field l="Brand"><input required className={input} list="fk-brands" value={f.brandName} onChange={set('brandName')} /><datalist id="fk-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist></Field>
      <Field l="Client (sees it on its Orders page)" className="sm:col-span-2"><select className={input} value={clientId ?? ''} onChange={(e) => setPicked(e.target.value || null)}><option value="">Not a Desk client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field l="PO date"><input required type="date" className={input} value={f.poDate} onChange={set('poDate')} /></Field>
      <Field l="PO expires on"><input type="date" className={input} value={f.expiryDate} onChange={set('expiryDate')} /></Field>
      <Field l="PO value (₹, with GST)"><input type="number" min="0.01" step="0.01" className={input} value={f.value} onChange={set('value')} /></Field>
      <Field l="Units"><input type="number" min="1" step="any" className={input} value={f.units} onChange={set('units')} /></Field>
      <Field l="Warehouse it goes to" className="sm:col-span-2"><input className={input} value={f.location} onChange={set('location')} /></Field>
      {!p && <Field l="Delivery date, if known"><input type="date" min={f.poDate} className={input} value={f.deliveryDate} onChange={set('deliveryDate')} /></Field>}
      {!p && <Field l="PO file"><input type="file" accept=".pdf,.xlsx,.xls,image/*" className={input} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>}
      <Field l="Notes" className="sm:col-span-2"><textarea rows={2} className={input} value={f.notes} onChange={set('notes')} /></Field>
      <div className="sm:col-span-2"><button className={primary} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save PO</button></div>
    </form>
  );
}

// ── One PO ───────────────────────────────────────────────────────────────────

const FILE_LABEL: Record<string, string> = { PO: 'PO', GRN_SLIP: 'GRN slip', PAYMENT: 'Payment advice', OTHER: 'Other' };

function PoView({ p, brands, clients, contacts, onClose, onChange, onStale }: { p: Po; brands: string[]; clients: Data['clients']; contacts: string[]; onClose: () => void; onChange: (p: Po) => void; onStale: () => Promise<void> }) {
  const now = today(), st = stageOf(p, now), m = moneyOf(p), late = daysLate(p.dueOn, now), on = PLATFORMS[platformOf(p.platform)], byMail = on.escalation === 'MAIL';
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'edit' | 'grn' | 'escalate' | 'cancel' | null>(null);
  const [delivery, setDelivery] = useState(p.deliveryDate ?? '');
  const [reason, setReason] = useState('');
  const [grn, setGrn] = useState({ date: p.grn?.date ?? now, no: p.grn?.no ?? '', value: String(p.grn?.value ?? p.value ?? ''), units: String(p.grn?.units ?? p.units ?? '') });
  const [slip, setSlip] = useState<File | null>(null);
  const [pay, setPay] = useState({ date: now, amount: '', utr: '', note: '', settles: false });
  const [kind, setKind] = useState('PAYMENT');

  const run = async (url: string, method: string, body: unknown, done: string) => {
    setBusy(true);
    try { onChange(await api<Po>(`/api/flipkart-pos/${p.id}${url}`, { method, body })); toast.success(done); setMode(null); return true; }
    catch (e) { toast.error((e as Error).message); void onStale(); return false; }
    finally { setBusy(false); }
  };
  const act = (body: Record<string, unknown>, done: string) => run('', 'PATCH', body, done);
  const saveGrn = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData(); for (const [k, v] of Object.entries(grn)) fd.set(k, v); if (slip) fd.set('file', slip);
    void run('/grn', 'POST', fd, 'GRN saved').then((ok) => { if (ok) setSlip(null); });
  };
  const savePay = (e: FormEvent) => {
    e.preventDefault();
    void act({ action: 'receipt', date: pay.date, amount: Number(pay.amount), utr: nul(pay.utr), note: nul(pay.note), settles: pay.settles }, 'Payment saved').then((ok) => { if (ok) setPay({ date: now, amount: '', utr: '', note: '', settles: false }); });
  };
  const addFile = (file: File | undefined) => { if (!file) return; const fd = new FormData(); fd.set('kind', kind); fd.set('file', file); void run('/files', 'POST', fd, 'File added'); };
  const box = 'rounded-lg border border-gray-200 p-4 dark:border-white/10';
  const hasSlip = p.files.some((f) => f.kind === 'GRN_SLIP'), short = !!Number(pay.amount) && Number(pay.amount) < m.outstanding - 1;
  const live = st !== 'CANCELLED', canEscalate = st === 'DUE' || st === 'ESCALATE' || st === 'ESCALATED';
  const mail = canEscalate && byMail ? escalationMail(p, now) : null;

  return (
    <Dialog wide title={<span className="flex flex-wrap items-center gap-2">{on.short} · {p.brandName} · {p.poNo} <Chip s={st} /></span>} onClose={onClose}>
      <div className="space-y-4">
        {st === 'CHECK' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-fuchsia-200 bg-fuchsia-50 p-3 text-sm text-fuchsia-900 dark:border-fuchsia-500/30 dark:bg-fuchsia-500/10 dark:text-fuchsia-200">
            {p.source === 'UPLOAD' ? 'Read from the uploaded file.' : 'Read from a mail.'} Compare it with the PO file, then confirm or correct it.
            <span className="flex gap-2"><button className={ghost} onClick={() => setMode('edit')}>Correct</button><button className={primary} disabled={busy} onClick={() => void act({ action: 'confirm' }, 'PO confirmed')}><Check className="h-4 w-4" /> It is right</button></span>
          </div>
        )}
        {st === 'CANCELLED' && <div className={cn(box, 'flex flex-wrap items-center justify-between gap-3 text-sm', muted)}>Cancelled: {p.cancelReason}<button className={ghost} disabled={busy} onClick={() => void act({ action: 'reopen' }, 'PO opened again')}>Open again</button></div>}

        {mode === 'edit' ? <div className={box}><PoForm p={p} brands={brands} clients={clients} onSaved={(x) => { onChange(x); setMode(null); }} /></div> : (
          <div className={box}>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {([['PO date', day(p.poDate)], ['Expires', day(p.expiryDate)], ['PO value', rs(p.value)], ['Units', p.units?.toLocaleString('en-IN')], ['Marketplace', on.name], ['Payment terms', `${p.paymentDays} days after the GRN`]] as const).map(([a, b]) => <div key={a}><dt className={cn('text-xs', muted)}>{a}</dt><dd className={strong}>{b || 'Not given'}</dd></div>)}
              <div className="col-span-2 sm:col-span-4"><dt className={cn('text-xs', muted)}>Client</dt><dd className={strong}>{clients.find((c) => c.id === p.clientId)?.name ?? <span className="text-amber-700 dark:text-amber-300">Not linked to a client: it will not show on a client&apos;s Orders page</span>}</dd></div>
              <div className="col-span-2 sm:col-span-4"><dt className={cn('text-xs', muted)}>Warehouse it goes to</dt><dd className={strong}>{p.location || 'Not given'}</dd></div>
              {p.notes && <div className="col-span-2 sm:col-span-4"><dt className={cn('text-xs', muted)}>Notes</dt><dd className={cn('whitespace-pre-wrap', strong)}>{p.notes}</dd></div>}
            </dl>
            {p.lines.length > 0 && <details className="mt-3 text-sm"><summary className={cn('cursor-pointer', muted)}>{p.lines.length} product{p.lines.length === 1 ? '' : 's'}</summary>
              <div className="overflow-x-auto"><table className="mt-2 w-full"><tbody>{p.lines.map((l, i) => <tr key={i} className="border-t border-gray-100 dark:border-white/5"><td className={td}>{l.name || l.sku}<span className={cn('block text-xs', muted)}>{l.name ? l.sku : ''}</span></td><td className={cn(td, 'text-right tabular-nums')}>{l.qty}</td><td className={cn(td, 'text-right tabular-nums')}>{rs(l.price)}</td></tr>)}</tbody></table></div></details>}
            {live && st !== 'CHECK' && <button className={cn(ghost, 'mt-3')} onClick={() => setMode('edit')}>Edit details</button>}
          </div>
        )}

        {live && st !== 'CHECK' && <>
          <form className={cn(box, 'flex flex-wrap items-end gap-3')} onSubmit={(e) => { e.preventDefault(); void act({ action: 'delivery', date: delivery }, 'Delivery date saved'); }}>
            <Field l="1. Delivery date"><input required type="date" min={p.poDate} className={input} value={delivery} onChange={(e) => setDelivery(e.target.value)} /></Field>
            <button className={p.deliveryDate ? ghost : primary} disabled={busy || !delivery || delivery === p.deliveryDate}>{p.deliveryDate ? 'Change' : 'Save'}</button>
          </form>

          <div className={box}>
            <h3 className={label}>2. GRN</h3>
            {p.grn && mode !== 'grn' ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p className={strong}>{day(p.grn.date)}{p.grn.no && ` · ${p.grn.no}`} · {rs(p.grn.value)}{p.grn.units != null && ` · ${p.grn.units} units`}{p.value != null && p.grn.value < p.value - 1 && <span className="block text-xs text-amber-700 dark:text-amber-300">{rs(Math.round((p.value - p.grn.value) * 100) / 100)} less than the PO</span>}</p>
                <button className={ghost} onClick={() => setMode('grn')}>Correct</button>
              </div>
            ) : (
              <form onSubmit={saveGrn} className="grid gap-3 sm:grid-cols-2">
                <Field l="GRN date"><input required type="date" min={p.poDate} max={now} className={input} value={grn.date} onChange={(e) => setGrn({ ...grn, date: e.target.value })} /></Field>
                <Field l="GRN number"><input className={input} value={grn.no} onChange={(e) => setGrn({ ...grn, no: e.target.value })} /></Field>
                <Field l={`GRN value (₹, what ${on.short} will pay)`}><input required type="number" min="0.01" step="0.01" className={input} value={grn.value} onChange={(e) => setGrn({ ...grn, value: e.target.value })} /></Field>
                <Field l="Units received"><input type="number" min="0" step="any" className={input} value={grn.units} onChange={(e) => setGrn({ ...grn, units: e.target.value })} /></Field>
                <Field l={hasSlip ? 'New GRN slip (keeps the old one too)' : 'GRN slip'} className="sm:col-span-2"><input required={!hasSlip} type="file" accept=".pdf,.xlsx,.xls,image/*" className={input} onChange={(e) => setSlip(e.target.files?.[0] ?? null)} /></Field>
                <div className="flex items-center gap-3 sm:col-span-2"><button className={primary} disabled={busy}>Save GRN</button>{mode === 'grn' && <button type="button" className={ghost} onClick={() => setMode(null)}>Keep as it was</button>}{grn.date && <span className={cn('text-xs', muted)}>Payment will be due {day(dueDate(grn.date, p.paymentDays))}</span>}</div>
              </form>
            )}
          </div>

          {p.grn && (
            <div className={box}>
              <h3 className={label}>3. Payment</h3>
              <p className={cn('mb-3 text-sm', strong)}>Due {day(p.dueOn)}{m.outstanding > 0 && late > 0 && <span className="text-red-600 dark:text-red-400"> ({late} day{late === 1 ? '' : 's'} late)</span>} · received {rs(m.paid)} · {m.outstanding > 0 ? `pending ${rs(m.outstanding)}` : m.deducted > 1 ? `closed, ${rs(m.deducted)} deducted` : 'fully paid'}</p>
              {p.receipts.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-2 text-sm dark:border-white/5">
                  <span className={strong}>{day(r.date)} · {rs(r.amount)}{r.utr && ` · UTR ${r.utr}`}<span className={cn('block text-xs', muted)}>{[r.note, r.settles && 'closes the PO', `by ${r.by}`].filter(Boolean).join(' · ')}</span></span>
                  <button aria-label="Remove this payment" className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Remove the payment of ${rs(r.amount)}?`)) void act({ action: 'removeReceipt', id: r.id }, 'Payment removed'); }}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
              {m.outstanding > 0 && (
                <form onSubmit={savePay} className="mt-2 grid gap-3 sm:grid-cols-2">
                  <Field l="Received on"><input required type="date" max={now} className={input} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
                  <Field l="Amount received (₹)"><input required type="number" min="0.01" step="0.01" className={input} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
                  <Field l="UTR"><input className={input} value={pay.utr} onChange={(e) => setPay({ ...pay, utr: e.target.value })} /></Field>
                  <Field l="Note"><input className={input} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
                  {short && <label className={cn('flex items-center gap-2 text-sm sm:col-span-2', strong)}><input type="checkbox" checked={pay.settles} onChange={(e) => setPay({ ...pay, settles: e.target.checked })} /> {on.short} deducted the rest ({rs(Math.round((m.outstanding - Number(pay.amount)) * 100) / 100)}). Close this PO.</label>}
                  <div className="flex flex-wrap gap-2 sm:col-span-2"><button className={primary} disabled={busy}>Save payment</button>{canEscalate && mode !== 'escalate' && <button type="button" className={ghost} onClick={() => setMode('escalate')}><Send className="h-4 w-4" /> {byMail ? (p.escalation?.count ? 'Escalate again' : 'Escalate to Flipkart Minutes') : p.escalation?.count ? 'Raised with Blinkit again' : 'Raised with Blinkit'}</button>}</div>
                </form>
              )}
              {p.escalation?.at && <p className={cn('mt-3 text-xs', muted)}>{byMail ? 'Escalated' : 'Raised'} {when(p.escalation.at)} by {p.escalation.by} {byMail ? 'to' : 'on the'} {p.escalation.to.join(', ')}{p.escalation.count > 1 && ` (${p.escalation.count} times)`}</p>}
              {mode === 'escalate' && canEscalate && !byMail && (
                <div className="mt-3 space-y-3 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
                  <p className={cn('text-sm', strong)}>Blinkit takes payment queries only on its Partners Biz portal, not by mail.<span className={cn('block text-xs', muted)}>Raise a payment query there for PO {p.poNo} ({rs(m.outstanding)} pending, due {day(p.dueOn)}), then mark it here. Desk sends nothing to Blinkit.</span></p>
                  <div className="flex gap-2"><button className={primary} disabled={busy} onClick={() => void act({ action: 'escalate' }, 'Marked as raised with Blinkit')}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} I have raised it on the portal</button><button className={ghost} onClick={() => setMode(null)}>Not now</button></div>
                </div>
              )}
              {mode === 'escalate' && mail && (
                <div className="mt-3 space-y-3 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
                  {contacts.length ? <>
                    <p className={cn('text-sm', strong)}>To: {contacts.join(', ')}<span className={cn('block text-xs', muted)}>Copy: info@backboneindia.com and Waseem. Subject: {mail.subject}</span></p>
                    <iframe title="The mail" sandbox="" srcDoc={mail.html} className="h-80 w-full rounded border border-gray-200 bg-white dark:border-white/10" />
                    <div className="flex gap-2"><button className={primary} disabled={busy} onClick={() => void act({ action: 'escalate' }, 'Escalation sent')}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send this mail</button><button className={ghost} onClick={() => setMode(null)}>Not now</button></div>
                  </> : <p className={cn('text-sm', strong)}>No Flipkart Minutes contact is saved yet. Close this and use Escalation contacts first.</p>}
                </div>
              )}
            </div>
          )}
        </>}

        <div className={box}>
          <h3 className={label}>Files</h3>
          {p.files.map((f) => <a key={f.fileId} href={`/api/flipkart-pos/${p.id}/files?fileId=${encodeURIComponent(f.fileId)}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 py-1 text-sm text-brand hover:underline dark:text-violet-300"><FileText className="h-4 w-4 shrink-0" /> {FILE_LABEL[f.kind] ?? f.kind}: {f.name}</a>)}
          {!p.files.length && <p className={cn('text-sm', muted)}>None yet.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select aria-label="Kind of file" className={cn(input, 'w-auto')} value={kind} onChange={(e) => setKind(e.target.value)}>{['PO', 'PAYMENT', 'OTHER'].map((k) => <option key={k} value={k}>{FILE_LABEL[k]}</option>)}</select>
            <label className={cn(ghost, 'cursor-pointer')}><Upload className="h-4 w-4" /> Add file<input type="file" className="sr-only" accept=".pdf,.xlsx,.xls,image/*" disabled={busy} onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
        </div>

        <details className={box}><summary className={cn('cursor-pointer text-sm', muted)}>History ({p.log.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">{[...p.log].reverse().map((l, i) => <li key={i} className={strong}>{l.text}<span className={cn('ml-2 text-xs', muted)}>{l.by}, {when(l.at)}</span></li>)}</ul>
        </details>

        {live && !p.receipts.length && (mode === 'cancel'
          ? <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act({ action: 'cancel', reason }, 'PO cancelled'); }}><Field l="Why is it cancelled?" className="grow"><input required minLength={3} className={input} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><button className={ghost} disabled={busy}>Cancel this PO</button></form>
          : <button className={cn('text-sm underline', muted)} onClick={() => setMode('cancel')}>Cancel this PO</button>)}
      </div>
    </Dialog>
  );
}

// ── Whom to escalate to ──────────────────────────────────────────────────────

function Contacts({ s, onClose, onSaved }: { s: PoSettings; onClose: () => void; onSaved: (s: PoSettings) => void }) {
  const { isAdmin } = useAuth();
  const { data: session } = useSession();
  const may = isAdmin || session?.user?.id === WASEEM;
  const [list, setList] = useState(s.contacts.join('\n'));
  const [auto, setAuto] = useState(s.autoEscalate);
  const [busy, setBusy] = useState(false);
  const contacts = list.split(/[\s,;]+/).filter(Boolean);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { onSaved(await api<PoSettings>('/api/flipkart-pos/settings', { method: 'PUT', body: { contacts, autoEscalate: auto } })); toast.success('Saved'); } catch (x) { toast.error((x as Error).message); setBusy(false); }
  };
  return (
    <Dialog title="Escalation contacts" onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field l="Flipkart Minutes emails, one per line"><textarea rows={4} disabled={!may} className={input} value={list} onChange={(e) => setList(e.target.value)} /></Field>
        <label className={cn('flex items-start gap-2 text-sm', strong)}><input type="checkbox" className="mt-1" disabled={!may || !contacts.length} checked={auto && contacts.length > 0} onChange={(e) => setAuto(e.target.checked)} />
          <span>Send the escalation by itself, two days after the due date<span className={cn('block text-xs', muted)}>Off: Afaq and Waseem are reminded, and one of them presses Escalate.</span></span></label>
        <p className={cn('text-xs', muted)}>Blinkit needs no contact here: its payment queries are raised on the Partners Biz portal, and Afaq and Waseem are reminded to do it.</p>
        {may ? <button className={primary} disabled={busy}>Save</button> : <p className={cn('text-sm', muted)}>Only an admin or Waseem can change this.</p>}
        {s.updatedByName && <p className={cn('text-xs', muted)}>Last changed by {s.updatedByName}</p>}
      </form>
    </Dialog>
  );
}
