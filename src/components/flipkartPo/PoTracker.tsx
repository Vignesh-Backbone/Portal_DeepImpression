'use client';

/**
 * Marketplace POs (Flipkart Minutes and Blinkit): from the PO to its invoices, each invoice's GRN and its payment. Waseem's team and admins, Afaq by name. Rules: src/lib/flipkartPo/rules.ts.
 * With `client` it is that client's tab on its own page (/clients/[id]?tab=pos) and shows only its POs; without, every PO:
 * as a page of its own (/flipkart-pos), or `inline` as the Marketplace POs section of My Brands (/my-brands?view=pos; /command-centre?view=pos still leads there).
 */
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, Download, Eye, FileText, Loader2, MailSearch, MessageCircle, Plus, Send, Trash2, Upload, Users, X } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import {
  PLATFORMS, PLATFORM_KEYS, STAGES, STAGE_LABEL, WASEEM, WA_KIND_LABEL, byMonth, cleanPoNo, clientFor, daysLate, dueDate, escalationMail, invStage, moneyOf, platformOf, poMoney, raisedAt, stageOf, summary, type Invoice, type Platform, type PoFacts, type PoLine, type Stage, type WaKind, type WaRead,
} from '@/lib/flipkartPo/rules';

interface Po extends PoFacts {
  id: string; poNo: string; poDate: string; expiryDate: string | null; brandName: string; clientId: string | null; location: string | null; units: number | null; lines: PoLine[]; paymentDays: number;
  files: { kind: string; inv?: string; fileId: string; name: string; at: string; by: string }[];
  log: { at: string; by: string; text: string }[]; notes: string | null; source: 'MANUAL' | 'MAIL' | 'UPLOAD'; cancelReason: string | null;
}
/** A file shared in the WhatsApp group, read by Desk and waiting to be put on a PO. */
interface WaFile { id: string; sender: string | null; caption: string | null; sentAt: string; fileName: string | null; hasFile: boolean; kind: WaKind; read: (WaRead & { why?: string }) | null; poId: string | null; clientId: string | null }
interface PoSettings { contacts: string[]; autoEscalate: boolean; updatedByName: string | null }
/** The client whose page the tracker sits on. */
type Of = { id: string; name: string };
interface Data { pos: Po[]; settings: PoSettings; brands: string[]; clients: { id: string; name: string }[]; mail: { connected: boolean; last: { at: string; read: number; added: number; errors: number } | null }; inbox?: WaFile[] }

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
  INVOICE: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300', GRN: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', PAYMENT: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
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
  const [dialog, setDialog] = useState<'new' | 'contacts' | 'portal' | null>(null);
  const [putId, setPutId] = useState<string | null>(null);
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
  const inbox = (data.inbox ?? []).filter((f) => !client || f.clientId === client.id), putting = inbox.find((f) => f.id === putId);
  const dropWa = (ids: string[]) => setData((d) => d && { ...d, inbox: (d.inbox ?? []).filter((f) => !ids.includes(f.id)) });
  const unlinked = client ? data.pos.filter((p) => !p.clientId).length : 0;
  const inside = !!client || !!inline, Title = inside ? 'h2' : 'h1';   // inside another page: that page has the h1 and the padding
  return (
    <div className={cn('space-y-5', !inside && 'p-4 md:p-6')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Title className={cn(inside ? 'text-base' : 'text-xl', 'font-semibold', strong)}>Marketplace POs</Title>
          <p className={cn('text-sm', muted)}>
            Blinkit, Flipkart Minutes and First Club. PO → delivery date → invoice → GRN and slip against the invoice → payment due 30 days after the GRN → paid, or escalated.{' '}
            {data.mail.connected ? data.mail.last ? `Mail last checked ${when(data.mail.last.at)}${data.mail.last.errors ? `, ${data.mail.last.errors} could not be read` : ''}.` : 'Mail not checked yet.' : 'The info@ mailbox is not connected: add POs by hand.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={ghost} onClick={() => setDialog('contacts')}><Users className="h-4 w-4" /> Escalation contacts</button>
          <button className={ghost} onClick={() => void scan()} disabled={scanning || !data.mail.connected}>{scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailSearch className="h-4 w-4" />} Check mail now</button>
          <button className={ghost} onClick={() => setDialog('new')}><Plus className="h-4 w-4" /> Add by hand</button>
          <button className={ghost} onClick={() => setDialog('portal')}><Upload className="h-4 w-4" /> Upload portal files</button>
          <label className={cn(primary, 'cursor-pointer', reading && 'pointer-events-none opacity-50')}>{reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {reading ? 'Reading the PO…' : 'Upload PO'}
            <input type="file" multiple accept=".pdf,.xlsx,.xls,.csv" className="sr-only" disabled={reading} onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
      </div>
      {unlinked > 0 && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{unlinked} PO{unlinked === 1 ? ' is' : 's are'} not linked to any client, so {unlinked === 1 ? 'it is' : 'they are'} not in this list. <a className="font-medium underline" href="/flipkart-pos">Open all POs</a> and pick the client on {unlinked === 1 ? 'it' : 'each'}.</p>}
      {!pos.length && (
        <div className={cn(card, 'p-5')}>
          <p className={cn('text-sm font-semibold', strong)}>No PO{client ? ` for ${client.name}` : ''} yet. This is how each one moves:</p>
          <ol className="mt-3 grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
            {[['Upload the PO', 'Press Upload PO and pick the PDF or Excel the marketplace sent. Desk reads the number, dates, value and products.'], ['Delivery date', 'Open the PO, check it against the file and add the date it is delivered.'], ['Invoice', 'Add the invoice raised against the PO: its number, date and value, with a copy. A PO supplied in parts has one invoice for each part.'], ['GRN and slip', 'When the marketplace receives the goods, add the GRN date, number and value against that invoice, and upload the slip.'], ['Payment', 'Desk works out the due date of each invoice. Record each payment as it comes; a late one is flagged and escalated.']].map(([t, d], i) => (
              <li key={t} className="rounded-lg border border-gray-200 p-3 dark:border-white/10"><span className="mb-1 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-xs font-semibold text-white">{i + 1}</span><span className={cn('block font-medium', strong)}>{t}</span><span className={cn('block', muted)}>{d}</span></li>
            ))}
          </ol>
          <p className={cn('mt-3 text-sm', muted)}>The client sees every checked PO, its invoices, their GRNs and payments on the Orders page of its own login.</p>
        </div>
      )}
      {inbox.length > 0 && <WaInbox files={inbox} pos={data.pos} onPut={setPutId} onGone={dropWa} />}
      <Board pos={pos} clients={data.clients} onOpen={setOpenId} of={client} />
      {dialog === 'new' && <Dialog title="Add a PO" onClose={closeDialog}><PoForm of={client} brands={data.brands} clients={data.clients} onSaved={(p) => { upsert(p); setDialog(null); setOpenId(p.id); }} /></Dialog>}
      {dialog === 'portal' && <PortalUpload clientId={client?.id} onClose={closeDialog} onSaved={(first) => { void load(); setDialog(null); if (first) setOpenId(first); }} />}
      {dialog === 'contacts' && <Contacts s={data.settings} onClose={closeDialog} onSaved={(settings) => { setData({ ...data, settings }); setDialog(null); }} />}
      {putting && <WaPut key={putting.id} f={putting} pos={data.pos.filter((p) => !p.cancelledAt && (!putting.clientId || p.clientId === putting.clientId))} onClose={() => setPutId(null)} onChange={upsert} onDone={() => { dropWa([putting.id]); setPutId(null); }} />}
      {open && <PoView key={open.id} p={open} brands={data.brands} clients={data.clients} contacts={data.settings.contacts} onClose={close} onChange={upsert} onStale={load} />}
    </div>
  );
}

// ── Files downloaded from the marketplace's portal ───────────────────────────

interface PortalStep { kind: 'PO' | 'INVOICE' | 'GRN' | 'PAYMENT'; poNo: string; text: string; ok: boolean; why?: string }
const STEP_LABEL: Record<PortalStep['kind'], string> = { PO: 'New PO', INVOICE: 'Invoice', GRN: 'GRN', PAYMENT: 'Payment' };

/**
 * "Upload portal files": the PO list, the GRN report and the payment advice from the marketplace's portal. Desk reads
 * them and shows each entry it would add; nothing is saved until the person presses Save.
 */
function PortalUpload({ clientId, onClose, onSaved }: { clientId?: string; onClose: () => void; onSaved: (firstPoId: string | null) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<'read' | 'save' | null>(null);
  const [read, setRead] = useState<{ found: unknown; steps: PortalStep[] } | null>(null);
  const send = async (found?: unknown) => {
    const fd = new FormData();
    for (const f of files) fd.append('file', f);
    if (clientId) fd.set('clientId', clientId);
    if (found) fd.set('found', JSON.stringify(found));
    return api<{ found?: unknown; steps: PortalStep[]; saved?: Po[] }>('/api/flipkart-pos/portal', { method: 'POST', body: fd });
  };
  const readNow = async () => {
    setBusy('read');
    try { const r = await send(); setRead({ found: r.found, steps: r.steps }); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not read the files.'); }
    setBusy(null);
  };
  const save = async () => {
    if (!read) return;
    setBusy('save');
    try {
      const r = await send(read.found), done = r.steps.filter((s) => s.ok).length, left = r.steps.filter((s) => !s.ok && s.why !== 'Already in the tracker');
      if (done) toast.success(`${done} entr${done === 1 ? 'y' : 'ies'} saved on ${r.saved?.length ?? 0} PO${r.saved?.length === 1 ? '' : 's'}.`); else toast.info('Nothing new to save.');
      if (left.length) toast.info(`${left.length} entr${left.length === 1 ? 'y was' : 'ies were'} not saved. Add ${left.length === 1 ? 'it' : 'them'} by hand.`);
      onSaved(r.saved?.[0]?.id ?? null);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); setBusy(null); }
  };
  const ok = read?.steps.filter((s) => s.ok) ?? [], not = read?.steps.filter((s) => !s.ok) ?? [];
  return (
    <Dialog title="Upload portal files" onClose={onClose} wide>
      {!read ? (
        <div className="space-y-4">
          <p className={cn('text-sm', muted)}>Pick what you downloaded from the Blinkit, Flipkart Minutes or First Club portal: the PO list or PO files, the GRN report, the payment advice. PDF, Excel, CSV or a screenshot, up to 5 files. Desk reads them and shows you every entry before anything is saved.</p>
          <label className={cn(ghost, 'cursor-pointer')}><Upload className="h-4 w-4" /> Choose files
            <input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,image/*" className="sr-only" disabled={!!busy} onChange={(e) => { setFiles(Array.from(e.target.files ?? []).slice(0, 5)); e.target.value = ''; }} />
          </label>
          {files.length > 0 && <ul className="space-y-1 text-sm">{files.map((f) => <li key={f.name + f.size} className="flex items-center gap-2"><FileText className={cn('h-4 w-4', muted)} /><span className={strong}>{f.name}</span></li>)}</ul>}
          <div className="flex justify-end gap-2">
            <button className={ghost} onClick={onClose} disabled={!!busy}>Cancel</button>
            <button className={primary} onClick={() => void readNow()} disabled={!files.length || !!busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} {busy ? 'Reading, up to a minute…' : 'Read the files'}</button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className={cn('text-sm', muted)}>{ok.length ? `Desk will save ${ok.length} entr${ok.length === 1 ? 'y' : 'ies'}. Check them against the portal, then save.` : 'Nothing new to save from these files.'}{not.length ? ` ${not.length} will not be saved; the reason is beside each.` : ''}</p>
          <div className="max-h-[55vh] overflow-auto rounded-lg border border-gray-200 dark:border-white/10">
            <table className="w-full">
              <thead><tr><th className={th}>Entry</th><th className={th}>PO</th><th className={th}>What the file says</th><th className={th}>Result</th></tr></thead>
              <tbody>
                {[...ok, ...not].map((s, i) => (
                  <tr key={i} className="border-t border-gray-100 align-top dark:border-white/5">
                    <td className={cn(td, 'whitespace-nowrap font-medium', strong)}>{STEP_LABEL[s.kind]}</td>
                    <td className={cn(td, 'whitespace-nowrap')}>{s.poNo || '—'}</td>
                    <td className={td}>{s.text}{s.ok && s.why && <span className={cn('block text-xs', muted)}>{s.why}</span>}</td>
                    <td className={td}>{s.ok ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-500/15 dark:text-green-300"><Check className="h-3 w-3" /> Will be saved</span>
                      : <span className="text-xs text-amber-800 dark:text-amber-200">{s.why}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <button className={ghost} onClick={() => setRead(null)} disabled={!!busy}>Other files</button>
            <button className={primary} onClick={() => void save()} disabled={!ok.length || !!busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save {ok.length} entr{ok.length === 1 ? 'y' : 'ies'}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ── Files from the WhatsApp group ────────────────────────────────────────────

const waLine = (f: WaFile) => {
  const r = f.read;
  if (!r) return f.kind === 'UNREAD' ? 'Desk could not read this file. Open it and fill in the figures.' : '';
  const inv = r.invoiceNo ? `Invoice ${r.invoiceNo}${r.invoiceDate ? ` of ${day(r.invoiceDate)}` : ''}${r.invoiceValue ? `, ${rs(r.invoiceValue)}` : ''}` : '';
  const grn = r.grnNo || r.grnDate || r.grnValue ? `GRN${r.grnNo ? ` ${r.grnNo}` : ''}${r.grnDate ? ` of ${day(r.grnDate)}` : ''}${r.grnValue ? `, ${rs(r.grnValue)}` : ''}` : '';
  return [f.kind === 'GRN' ? grn : inv, f.kind === 'GRN' ? inv : grn].filter(Boolean).join(' · ') || 'No figures could be read from it.';
};

/** Invoices, GRNs and delivery proofs shared in the group. Desk has read each one; a person checks it and puts it on its PO. */
function WaInbox({ files, pos, onPut, onGone }: { files: WaFile[]; pos: Po[]; onPut: (id: string) => void; onGone: (ids: string[]) => void }) {
  const [busy, setBusy] = useState(false);
  const withFile = files.filter((f) => f.hasFile), none = files.filter((f) => !f.hasFile);
  const dismiss = async (ids: string[]) => {
    setBusy(true);
    try { for (const id of ids) await api(`/api/flipkart-pos/inbox/${id}`, { method: 'POST', body: { action: 'dismiss' } }); onGone(ids); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <section className={cn(card, 'p-4')}>
      <h3 className={cn('flex items-center gap-2 text-sm font-semibold', strong)}><MessageCircle className="h-4 w-4 text-emerald-600" /> From the WhatsApp group{withFile.length ? ` · ${withFile.length} to put on a PO` : ''}</h3>
      <p className={cn('mt-0.5 text-sm', muted)}>Files shared in the group. Desk has read each one: check the figures against the file, then put it on its PO. Nothing is saved on a PO until you do.</p>
      {none.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <span>{none.length} file{none.length === 1 ? ' was' : 's were'} shared in the group but did not reach Desk ({none[0].read?.why ?? 'no file was passed on'}) Last one: {none[0].sender || 'someone'}, {when(none[0].sentAt)}. Upload {none.length === 1 ? 'it' : 'them'} on the PO by hand.</span>
          <button className="font-medium underline disabled:opacity-50" disabled={busy} onClick={() => void dismiss(none.map((f) => f.id))}>Clear</button>
        </p>
      )}
      {withFile.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100 dark:divide-white/5">
          {withFile.map((f) => {
            const po = pos.find((p) => p.id === f.poId);
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', f.kind === 'UNREAD' ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200')}>{WA_KIND_LABEL[f.kind]}</span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block', strong)}>{waLine(f)}</span>
                  <span className={cn('block text-xs', muted)}>{po ? `Reads as PO ${po.poNo}` : f.read?.poNo ? `PO ${f.read.poNo} is not in the tracker` : 'No PO number on it: pick the PO'} · {f.sender || 'Someone'}, {when(f.sentAt)}{f.caption ? ` · “${f.caption.slice(0, 80)}”` : ''}</span>
                </span>
                <a className={ghost} href={`/api/flipkart-pos/inbox/${f.id}`} target="_blank" rel="noreferrer"><Eye className="h-4 w-4" /> View</a>
                <button className={primary} disabled={busy} onClick={() => onPut(f.id)}>Put on PO</button>
                <button className={ghost} disabled={busy} onClick={() => void dismiss([f.id])}>Not needed</button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Puts one WhatsApp file on a PO: as an invoice, as the GRN slip of an invoice, or as a delivery proof. The figures Desk read are filled in to be checked. */
function WaPut({ f, pos, onClose, onChange, onDone }: { f: WaFile; pos: Po[]; onClose: () => void; onChange: (p: Po) => void; onDone: () => void }) {
  const r = f.read, now = today();
  const [poId, setPoId] = useState(f.poId && pos.some((p) => p.id === f.poId) ? f.poId : '');
  const [as, setAs] = useState<'INVOICE' | 'GRN' | 'OTHER'>(f.kind === 'GRN' ? 'GRN' : f.kind === 'POD' || f.kind === 'OTHER' ? 'OTHER' : 'INVOICE');
  const [inv, setInv] = useState({ no: r?.invoiceNo ?? '', date: r?.invoiceDate ?? '', value: r?.invoiceValue ? String(r.invoiceValue) : '', units: r?.units ? String(r.units) : '' });
  const [grn, setGrn] = useState({ invoiceId: '', no: r?.grnNo ?? '', date: r?.grnDate ?? '', value: r?.grnValue ? String(r.grnValue) : '', units: '' });
  const [busy, setBusy] = useState(false);
  const po = pos.find((p) => p.id === poId);
  const same = po?.invoices.find((i) => inv.no.trim() && cleanPoNo(i.no) === cleanPoNo(inv.no));
  // the invoice the GRN is for: the one picked, else the one whose number is on the file, else the only one still waiting
  const waiting = po?.invoices.filter((i) => !i.grn) ?? [];
  const grnInv = po?.invoices.find((i) => i.id === grn.invoiceId) ?? po?.invoices.find((i) => r?.invoiceNo && cleanPoNo(i.no) === cleanPoNo(r.invoiceNo)) ?? (waiting.length === 1 ? waiting[0] : undefined);
  const attach = (kind: string, invoiceId: string | null, done: boolean) => api<Po>(`/api/flipkart-pos/inbox/${f.id}`, { method: 'POST', body: { action: 'attach', poId, kind, invoiceId, done } });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!po) return;
    setBusy(true);
    try {
      if (as === 'INVOICE') {
        let on = same;
        if (!on) {
          const next = await api<Po>(`/api/flipkart-pos/${po.id}`, { method: 'PATCH', body: { action: 'invoice', no: inv.no, date: inv.date, value: Number(inv.value), units: numOr(inv.units) } });
          onChange(next);
          on = next.invoices.find((i) => cleanPoNo(i.no) === cleanPoNo(inv.no));
        }
        onChange(await attach('INVOICE', on?.id ?? null, true));
        toast.success(same ? `The file is on invoice ${same.no}.` : `Invoice ${inv.no} added to PO ${po.poNo}.`);
      } else if (as === 'GRN') {
        if (!grnInv) throw new Error('Pick the invoice this GRN is for.');
        onChange(await attach('GRN_SLIP', grnInv.id, false));   // the slip first: the GRN is not saved without one
        const fd = new FormData();
        for (const [k, v] of Object.entries({ invoiceId: grnInv.id, date: grn.date, no: grn.no, value: grn.value, units: grn.units || '0' })) fd.set(k, v);
        onChange(await api<Po>(`/api/flipkart-pos/${po.id}/grn`, { method: 'POST', body: fd }));
        await api(`/api/flipkart-pos/inbox/${f.id}`, { method: 'POST', body: { action: 'done' } });
        toast.success(`GRN saved on invoice ${grnInv.no}. Payment due ${day(dueDate(grn.date, po.paymentDays))}.`);
      } else {
        onChange(await attach('OTHER', null, true));
        toast.success(`The file is on PO ${po.poNo}.`);
      }
      onDone();
    } catch (err) { toast.error((err as Error).message); }
    setBusy(false);
  };

  return (
    <Dialog title={`${WA_KIND_LABEL[f.kind]} from WhatsApp`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <p className={cn('text-sm', muted)}>{f.sender || 'Someone'}, {when(f.sentAt)}. <a className="font-medium text-brand underline" href={`/api/flipkart-pos/inbox/${f.id}`} target="_blank" rel="noreferrer">Open the file</a> and check each figure against it.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field l="PO"><select className={input} required value={poId} onChange={(e) => setPoId(e.target.value)}><option value="">Pick the PO</option>{pos.map((p) => <option key={p.id} value={p.id}>{p.poNo} · {p.location ?? p.brandName}{p.value ? ` · ${rs(p.value)}` : ''}</option>)}</select></Field>
          <Field l="This file is"><select className={input} value={as} onChange={(e) => setAs(e.target.value as typeof as)}><option value="INVOICE">An invoice</option><option value="GRN">A GRN (the slip)</option><option value="OTHER">A delivery proof or other document</option></select></Field>
        </div>
        {r?.poNo && po && r.poNo !== po.poNo && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">The file reads PO {r.poNo}, not {po.poNo}. Check you picked the right PO.</p>}
        {po?.needsCheck && as !== 'OTHER' && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">PO {po.poNo} has not been checked yet. Open it and check it first.</p>}
        {as === 'INVOICE' && (same
          ? <p className={cn('text-sm', muted)}>Invoice {same.no} is already on this PO ({day(same.date)}, {rs(same.value)}). The file will be kept with it.</p>
          : <div className="grid gap-3 sm:grid-cols-2">
              <Field l="Invoice number"><input className={input} required value={inv.no} onChange={(e) => setInv({ ...inv, no: e.target.value })} /></Field>
              <Field l="Invoice date"><input type="date" className={input} required max={now} value={inv.date} onChange={(e) => setInv({ ...inv, date: e.target.value })} /></Field>
              <Field l="Invoice value (₹, with tax)"><input type="number" step="0.01" min="0.01" className={input} required value={inv.value} onChange={(e) => setInv({ ...inv, value: e.target.value })} /></Field>
              <Field l="Units"><input type="number" step="any" min="0" className={input} value={inv.units} onChange={(e) => setInv({ ...inv, units: e.target.value })} /></Field>
            </div>)}
        {as === 'GRN' && (!po ? null : !po.invoices.length
          ? <p className={cn('text-sm', muted)}>This PO has no invoice yet. The GRN is against an invoice: add the invoice first.</p>
          : <div className="grid gap-3 sm:grid-cols-2">
              <Field l="For invoice"><select className={input} required value={grnInv?.id ?? ''} onChange={(e) => setGrn({ ...grn, invoiceId: e.target.value })}><option value="">Pick the invoice</option>{po.invoices.map((i) => <option key={i.id} value={i.id}>{i.no} · {day(i.date)} · {rs(i.value)}{i.grn ? ' · has a GRN (will be corrected)' : ''}</option>)}</select></Field>
              <Field l="GRN number"><input className={input} value={grn.no} onChange={(e) => setGrn({ ...grn, no: e.target.value })} /></Field>
              <Field l="GRN date"><input type="date" className={input} required max={now} value={grn.date} onChange={(e) => setGrn({ ...grn, date: e.target.value })} /></Field>
              <Field l="GRN value (₹ accepted)"><input type="number" step="0.01" min="0.01" className={input} required value={grn.value} onChange={(e) => setGrn({ ...grn, value: e.target.value })} /></Field>
              <Field l="Units received"><input type="number" step="any" min="0" className={input} value={grn.units} onChange={(e) => setGrn({ ...grn, units: e.target.value })} /></Field>
              {grn.date && <p className={cn('self-end text-sm', muted)}>Payment will fall due on {day(dueDate(grn.date, po.paymentDays))}.</p>}
            </div>)}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={ghost} onClick={onClose}>Cancel</button>
          <button className={primary} disabled={busy || !po || (as === 'GRN' && !po.invoices.length)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {as === 'INVOICE' ? (same ? 'Keep the file with it' : 'Add the invoice') : as === 'GRN' ? 'Save the GRN' : 'Put on the PO'}</button>
        </div>
      </form>
    </Dialog>
  );
}

// ── Dashboard and list ───────────────────────────────────────────────────────

/** What the team does next on a PO at each stage: the button on its row. */
const NEXT: Partial<Record<Stage, string>> = { CHECK: 'Check the PO', DELIVERY: 'Add delivery date', INVOICE: 'Add invoice', GRN: 'Add GRN and slip', PAYMENT: 'Record payment', DUE: 'Record payment', ESCALATE: 'Escalate', ESCALATED: 'Record payment' };
const FILTERS: Record<string, Stage[]> = { DELIVERY: ['CHECK', 'DELIVERY'], INVOICE: ['INVOICE'], GRN: ['GRN'], OWED: ['PAYMENT', 'DUE', 'ESCALATE', 'ESCALATED'], LATE: ['DUE', 'ESCALATE', 'ESCALATED'] };
/** The earliest due date among the PO's unpaid invoices. */
const nextDue = (p: Po) => p.invoices.filter((i) => i.dueOn && moneyOf(i).outstanding > 0).map((i) => i.dueOn!).sort()[0] ?? '9999';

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
  const closed = (p: Po) => { const st = stageOf(p, now); return st === 'PAID' || st === 'CANCELLED'; };
  const shown = mine.filter((p) => {
    const st = stageOf(p, now);
    const inStage = filter === 'ALL' ? true : filter === 'OPEN' ? st !== 'PAID' && st !== 'CANCELLED' : FILTERS[filter] ? FILTERS[filter].includes(st) : st === filter;
    return inStage && `${p.poNo} ${p.brandName} ${p.location ?? ''} ${p.invoices.map((i) => i.no).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase());
  }).sort((a, b) => closed(a) || closed(b) ? b.poDate.localeCompare(a.poDate) : nextDue(a).localeCompare(nextDue(b)) || a.poDate.localeCompare(b.poDate));
  const tiles = [
    { k: 'OPEN', l: 'Open POs', v: String(s.open), n: rs(s.openValue) },
    { k: 'DELIVERY', l: 'Step 1 · Delivery date needed', v: String(s.delivery), n: 'check, then add the date' },
    { k: 'INVOICE', l: 'Step 2 · Invoice needed', v: String(s.invoice), n: 'invoice against the PO' },
    { k: 'GRN', l: 'Step 3 · Waiting for GRN', v: String(s.grn), n: 'GRN date and slip' },
    { k: 'OWED', l: 'Step 4 · Payment pending', v: rs(s.outstanding), n: s.dueSoon ? `${rs(s.dueSoon)} due in 7 days` : 'nothing due in 7 days' },
    { k: 'LATE', l: 'Overdue', v: rs(s.overdue), n: `${s.overdueCount} invoice${s.overdueCount === 1 ? '' : 's'}`, bad: s.overdue > 0 },
    { k: 'PAID', l: 'Step 5 · Paid this month', v: rs(s.received), n: 'all POs' },
  ];
  const csv = () => {
    const cell = (v: unknown) => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    // one line per invoice; a PO with no invoice yet has one line
    const rows = [['Marketplace', 'PO', 'Brand', 'PO date', 'Deliver to', 'PO value', 'Delivery date', 'Invoice', 'Invoice date', 'Invoice value', 'GRN date', 'GRN no', 'GRN value', 'Due on', 'Received', 'Payments', 'Pending', 'Days late', 'Status'],
      ...shown.flatMap((p) => {
        const head = [PLATFORMS[platformOf(p.platform)].name, p.poNo, p.brandName, p.poDate, p.location, p.value, p.deliveryDate];
        if (!p.invoices.length) return [[...head, '', '', '', '', '', '', '', '', '', '', '', STAGE_LABEL[stageOf(p, now)]]];
        return p.invoices.map((i) => { const m = moneyOf(i); return [...head, i.no, i.date, i.value, i.grn?.date, i.grn?.no, i.grn?.value, i.dueOn, m.paid, i.receipts.map((r) => `${r.amount} on ${r.date}`).join('; '), i.grn ? m.outstanding : '', m.outstanding ? daysLate(i.dueOn, now) : 0, p.cancelledAt ? STAGE_LABEL.CANCELLED : STAGE_LABEL[invStage(i, now)]]; });
      })];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = `marketplace-pos-${now}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Marketplace">
        {([['', 'All platforms'], ...PLATFORM_KEYS.map((k) => [k, PLATFORMS[k].name])] as [string, string][]).map(([k, name]) => { const n = pos.filter((p) => (!brand || p.brandName === brand) && (!k || platformOf(p.platform) === k)).length; return (
          <button key={k || 'all'} onClick={() => setPlatform(k)} aria-pressed={platform === k} className={cn('rounded-full border px-4 py-1.5 text-sm font-medium', platform === k ? 'border-brand bg-brand text-white' : cn(card, 'hover:border-brand', strong))}>{name}<span className="ml-1.5 font-normal opacity-70">{n}</span></button>
        ); })}
      </div>
      {/* four across at most, so a full rupee figure fits on one line */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <button key={t.k} onClick={() => setFilter(t.k)} aria-pressed={filter === t.k} className={cn(card, 'min-w-0 p-4 text-left hover:border-brand', filter === t.k && 'border-brand ring-1 ring-brand')}>
            <span className={cn('block text-xs', muted)}>{t.l}</span>
            <span className={cn('mt-1 block whitespace-nowrap text-base font-semibold tabular-nums sm:text-xl', t.bad ? 'text-red-600 dark:text-red-400' : strong)}>{t.v}</span>
            <span className={cn('block text-xs', muted)}>{t.n}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(input, 'max-w-56')} placeholder="PO, invoice, brand or warehouse" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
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
        <table className="w-full min-w-[1320px]">
          <thead><tr>{['PO', 'Brand', 'PO value', 'Delivery', 'Invoice', 'Invoice value', 'GRN', 'GRN value', 'Due on', 'Received', 'Pending', 'Status', 'Next step'].map((h) => <th key={h} className={cn(th, /value|Pending|Received/.test(h) && 'text-right')}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((p) => {
              const st = stageOf(p, now);
              // one line per invoice, so the columns of an invoice stay level
              const per = (f: (i: Invoice) => ReactNode) => p.invoices.map((i) => <span key={i.id} className="block whitespace-nowrap tabular-nums">{f(i) || '\u00a0'}</span>);
              return (
                <tr key={p.id} onClick={() => onOpen(p.id)} className="cursor-pointer border-t border-gray-100 align-top hover:bg-gray-50 dark:border-white/5 dark:hover:bg-white/5">
                  <td className={td}><button className={cn('font-medium', strong)} onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{p.poNo}</button><span className={cn('block whitespace-nowrap text-xs', muted)}>{PLATFORMS[platformOf(p.platform)].short} · {day(p.poDate)}</span></td>
                  <td className={td}>{p.brandName}<span className={cn('block max-w-56 truncate text-xs', muted)}>{p.location}</span></td>
                  <td className={cn(td, 'text-right tabular-nums')}>{rs(p.value)}</td>
                  <td className={cn(td, 'whitespace-nowrap')}>{day(p.deliveryDate) || <span className={muted}>Not set</span>}</td>
                  <td className={td}>{p.invoices.length ? per((i) => <>{i.no} <span className={muted}>· {day(i.date)}</span></>) : <span className={muted}>None yet</span>}</td>
                  <td className={cn(td, 'text-right')}>{per((i) => rs(i.value))}</td>
                  <td className={td}>{per((i) => i.grn ? <>{day(i.grn.date)}{i.grn.no && <span className={muted}> · {i.grn.no}</span>}</> : <span className={muted}>Awaited</span>)}</td>
                  <td className={cn(td, 'text-right')}>{per((i) => rs(i.grn?.value))}</td>
                  <td className={td}>{per((i) => { const late = moneyOf(i).outstanding ? daysLate(i.dueOn, now) : 0; return <>{day(i.dueOn)}{late > 0 && <span className="text-xs text-red-600 dark:text-red-400"> · {late} day{late === 1 ? '' : 's'} late</span>}</>; })}</td>
                  <td className={cn(td, 'text-right')}>{per((i) => { const m = moneyOf(i); return m.paid || m.deducted > 1 ? <>{rs(m.paid)}{m.deducted > 1 && <span className="text-xs text-amber-700 dark:text-amber-300"> · {rs(m.deducted)} deducted</span>}</> : null; })}</td>
                  <td className={cn(td, 'text-right')}>{per((i) => (i.grn ? rs(moneyOf(i).outstanding) : null))}</td>
                  <td className={td}><Chip s={st} /></td>
                  <td className={td}>{NEXT[st] && <button className={cn(st === 'CHECK' || st === 'ESCALATE' ? primary : ghost, 'whitespace-nowrap px-2.5 py-1 text-xs')} onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>{NEXT[st]}</button>}</td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={13} className={cn(td, 'py-8 text-center', muted)}>{pos.length ? 'No PO matches.' : 'No PO yet. Upload one, or check the mail.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {months.length > 0 && (
        <div className={cn(card, 'overflow-x-auto')}>
          <h2 className={cn('px-3 pt-3 text-sm font-semibold', strong)}>By month of PO</h2>
          <table className="w-full min-w-[720px]">
            <thead><tr>{['Month', 'POs', 'Ordered', 'Invoiced', 'Received by the marketplace (GRN)', 'Paid', 'Pending'].map((h, i) => <th key={h} className={cn(th, i > 0 && 'text-right')}>{h}</th>)}</tr></thead>
            <tbody>{months.map((r) => (
              <tr key={r.month} className="border-t border-gray-100 dark:border-white/5">
                <td className={td}>{new Date(`${r.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td>
                {[r.pos, rs(r.ordered), rs(r.invoiced), rs(r.grn), rs(r.paid), rs(r.outstanding)].map((v, i) => <td key={i} className={cn(td, 'text-right tabular-nums')}>{v}</td>)}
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

const FILE_LABEL: Record<string, string> = { PO: 'PO', INVOICE: 'Invoice', GRN_SLIP: 'GRN slip', PAYMENT: 'Payment advice', OTHER: 'Other' };
const box = 'rounded-lg border border-gray-200 p-4 dark:border-white/10';
type Run = (url: string, method: string, body: unknown, done: string) => Promise<boolean>;

function PoView({ p, brands, clients, contacts, onClose, onChange, onStale }: { p: Po; brands: string[]; clients: Data['clients']; contacts: string[]; onClose: () => void; onChange: (p: Po) => void; onStale: () => Promise<void> }) {
  const now = today(), st = stageOf(p, now), $ = poMoney(p), on = PLATFORMS[platformOf(p.platform)];
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'edit' | 'invoice' | 'cancel' | null>(null);
  const [delivery, setDelivery] = useState(p.deliveryDate ?? '');
  const [reason, setReason] = useState('');
  const blank = { no: '', date: now, value: p.invoices.length || p.value == null ? '' : String(p.value), units: '' };
  const [inv, setInv] = useState(blank);
  const [copy, setCopy] = useState<File | null>(null);
  const [kind, setKind] = useState('PAYMENT');

  const call = async (url: string, method: string, body: unknown): Promise<Po | null> => {
    setBusy(true);
    try { const x = await api<Po>(`/api/flipkart-pos/${p.id}${url}`, { method, body }); onChange(x); return x; }
    catch (e) { toast.error((e as Error).message); void onStale(); return null; }
    finally { setBusy(false); }
  };
  const run: Run = async (url, method, body, done) => { const x = await call(url, method, body); if (x) { toast.success(done); setMode(null); } return !!x; };
  const act = (body: Record<string, unknown>, done: string) => run('', 'PATCH', body, done);
  const saveInvoice = async (e: FormEvent) => {
    e.preventDefault();
    const x = await call('', 'PATCH', { action: 'invoice', no: inv.no, date: inv.date, value: Number(inv.value), units: numOr(inv.units) });
    const made = x?.invoices.find((i) => !p.invoices.some((o) => o.id === i.id));
    if (!x || !made) return;
    if (copy) { const fd = new FormData(); fd.set('kind', 'INVOICE'); fd.set('invoiceId', made.id); fd.set('file', copy); if (!(await call('/files', 'POST', fd))) toast.error('The invoice is saved, but its copy is not. Add it under Files.'); }
    toast.success('Invoice saved'); setMode(null); setInv({ ...blank, value: '' }); setCopy(null);
  };
  const addFile = (file: File | undefined) => { if (!file) return; const fd = new FormData(); fd.set('kind', kind); fd.set('file', file); void run('/files', 'POST', fd, 'File added'); };
  const live = st !== 'CANCELLED', adding = mode === 'invoice' || !p.invoices.length;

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

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={cn(label, 'mb-0')}>2. Invoices against this PO{p.invoices.length > 0 && <span className="normal-case tracking-normal"> · {rs($.invoiced)} invoiced{p.value != null && ` of ${rs(p.value)}`}{p.value != null && $.invoiced > p.value + 1 && <span className="text-amber-700 dark:text-amber-300"> (more than the PO)</span>}</span>}</h3>
              {!adding && <button className={ghost} onClick={() => setMode('invoice')}><Plus className="h-4 w-4" /> Add invoice</button>}
            </div>
            {p.invoices.map((i) => <InvoiceCard key={i.id} p={p} i={i} contacts={contacts} busy={busy} run={run} />)}
            {adding && (
              <form onSubmit={saveInvoice} className={cn(box, 'grid gap-3 sm:grid-cols-2')}>
                <Field l="Invoice number"><input required className={input} value={inv.no} onChange={(e) => setInv({ ...inv, no: e.target.value })} /></Field>
                <Field l="Invoice date"><input required type="date" min={p.poDate} max={now} className={input} value={inv.date} onChange={(e) => setInv({ ...inv, date: e.target.value })} /></Field>
                <Field l="Invoice value (₹, with GST)"><input required type="number" min="0.01" step="0.01" className={input} value={inv.value} onChange={(e) => setInv({ ...inv, value: e.target.value })} /></Field>
                <Field l="Units invoiced"><input type="number" min="1" step="any" className={input} value={inv.units} onChange={(e) => setInv({ ...inv, units: e.target.value })} /></Field>
                <Field l="Invoice copy" className="sm:col-span-2"><input type="file" accept=".pdf,.xlsx,.xls,image/*" className={input} onChange={(e) => setCopy(e.target.files?.[0] ?? null)} /></Field>
                <div className="flex items-center gap-3 sm:col-span-2"><button className={primary} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save invoice</button>{mode === 'invoice' && <button type="button" className={ghost} onClick={() => setMode(null)}>Not now</button>}<span className={cn('text-xs', muted)}>The GRN and the payment are then recorded against this invoice.</span></div>
              </form>
            )}
          </div>
        </>}

        <div className={box}>
          <h3 className={label}>Files</h3>
          {p.files.map((f) => { const of = p.invoices.find((i) => i.id === f.inv); return <a key={f.fileId} href={`/api/flipkart-pos/${p.id}/files?fileId=${encodeURIComponent(f.fileId)}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 py-1 text-sm text-brand hover:underline dark:text-violet-300"><FileText className="h-4 w-4 shrink-0" /> {FILE_LABEL[f.kind] ?? f.kind}{of && f.kind !== 'INVOICE' ? `, invoice ${of.no}` : of ? ` ${of.no}` : ''}: {f.name}</a>; })}
          {!p.files.length && <p className={cn('text-sm', muted)}>None yet.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select aria-label="Kind of file" className={cn(input, 'w-auto')} value={kind} onChange={(e) => setKind(e.target.value)}>{['PO', 'INVOICE', 'PAYMENT', 'OTHER'].map((k) => <option key={k} value={k}>{FILE_LABEL[k]}</option>)}</select>
            <label className={cn(ghost, 'cursor-pointer')}><Upload className="h-4 w-4" /> Add file<input type="file" className="sr-only" accept=".pdf,.xlsx,.xls,image/*" disabled={busy} onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
          </div>
        </div>

        <details className={box}><summary className={cn('cursor-pointer text-sm', muted)}>History ({p.log.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">{[...p.log].reverse().map((l, i) => <li key={i} className={strong}>{l.text}<span className={cn('ml-2 text-xs', muted)}>{l.by}, {when(l.at)}</span></li>)}</ul>
        </details>

        {live && $.paid === 0 && (mode === 'cancel'
          ? <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act({ action: 'cancel', reason }, 'PO cancelled'); }}><Field l="Why is it cancelled?" className="grow"><input required minLength={3} className={input} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><button className={ghost} disabled={busy}>Cancel this PO</button></form>
          : <button className={cn('text-sm underline', muted)} onClick={() => setMode('cancel')}>Cancel this PO</button>)}
      </div>
    </Dialog>
  );
}

/** One invoice of the PO: the invoice itself, its GRN and slip, and the payment against it. */
function InvoiceCard({ p, i, contacts, busy, run }: { p: Po; i: Invoice; contacts: string[]; busy: boolean; run: Run }) {
  const now = today(), st = invStage(i, now), m = moneyOf(i), late = daysLate(i.dueOn, now), on = PLATFORMS[platformOf(p.platform)], byMail = on.escalation === 'MAIL';
  const [mode, setMode] = useState<'edit' | 'grn' | 'escalate' | null>(null);
  const [f, setF] = useState({ no: i.no, date: i.date, value: String(i.value), units: i.units != null ? String(i.units) : '' });
  const [grn, setGrn] = useState({ date: i.grn?.date ?? now, no: i.grn?.no ?? '', value: String(i.grn?.value ?? i.value), units: String(i.grn?.units ?? i.units ?? '') });
  const [slip, setSlip] = useState<File | null>(null);
  const [pay, setPay] = useState({ date: now, amount: '', utr: '', note: '', settles: false });
  const done = (ok: boolean) => { if (ok) setMode(null); return ok; };
  const act = (body: Record<string, unknown>, said: string) => run('', 'PATCH', body, said).then(done);
  const saveGrn = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData(); fd.set('invoiceId', i.id); for (const [k, v] of Object.entries(grn)) fd.set(k, v); if (slip) fd.set('file', slip);
    void run('/grn', 'POST', fd, 'GRN saved').then(done).then((ok) => { if (ok) setSlip(null); });
  };
  const savePay = (e: FormEvent) => {
    e.preventDefault();
    void act({ action: 'receipt', invoiceId: i.id, date: pay.date, amount: Number(pay.amount), utr: nul(pay.utr), note: nul(pay.note), settles: pay.settles }, 'Payment saved').then((ok) => { if (ok) setPay({ date: now, amount: '', utr: '', note: '', settles: false }); });
  };
  const hasSlip = p.files.some((x) => x.kind === 'GRN_SLIP' && (x.inv ?? 'first') === i.id), short = !!Number(pay.amount) && Number(pay.amount) < m.outstanding - 1;
  const canEscalate = st === 'DUE' || st === 'ESCALATE' || st === 'ESCALATED';
  const mail = canEscalate && byMail ? escalationMail(p, i, now) : null;
  const sub = 'mt-3 border-t border-gray-100 pt-3 dark:border-white/5';

  return (
    <div className={box}>
      {mode === 'edit' ? (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act({ action: 'invoice', id: i.id, no: f.no, date: f.date, value: Number(f.value), units: numOr(f.units) }, 'Invoice saved'); }}>
          <Field l="Invoice number"><input required className={input} value={f.no} onChange={(e) => setF({ ...f, no: e.target.value })} /></Field>
          <Field l="Invoice date"><input required type="date" min={p.poDate} max={i.grn?.date ?? now} className={input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field l="Invoice value (₹, with GST)"><input required type="number" min="0.01" step="0.01" className={input} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field l="Units invoiced"><input type="number" min="1" step="any" className={input} value={f.units} onChange={(e) => setF({ ...f, units: e.target.value })} /></Field>
          <div className="flex gap-2 sm:col-span-2"><button className={primary} disabled={busy}>Save invoice</button><button type="button" className={ghost} onClick={() => setMode(null)}>Keep as it was</button></div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className={cn('flex flex-wrap items-center gap-2 font-medium', strong)}>Invoice {i.no} · {day(i.date)} · {rs(i.value)}{i.units != null && ` · ${i.units} units`} <Chip s={st} /></p>
          <span className="flex gap-2"><button className={ghost} onClick={() => setMode('edit')}>Correct</button>{!i.receipts.length && <button aria-label={`Remove invoice ${i.no}`} className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Remove invoice ${i.no}${i.grn ? ' and its GRN' : ''}?`)) void act({ action: 'removeInvoice', id: i.id }, 'Invoice removed'); }}><Trash2 className="h-4 w-4" /></button>}</span>
        </div>
      )}

      <div className={sub}>
        <h4 className={label}>GRN against this invoice</h4>
        {i.grn && mode !== 'grn' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className={strong}>{day(i.grn.date)}{i.grn.no && ` · ${i.grn.no}`} · {rs(i.grn.value)}{i.grn.units != null && ` · ${i.grn.units} units`}{i.grn.value < i.value - 1 && <span className="block text-xs text-amber-700 dark:text-amber-300">{rs(Math.round((i.value - i.grn.value) * 100) / 100)} less than the invoice</span>}</p>
            <button className={ghost} onClick={() => setMode('grn')}>Correct</button>
          </div>
        ) : (
          <form onSubmit={saveGrn} className="grid gap-3 sm:grid-cols-2">
            <Field l="GRN date"><input required type="date" min={i.date} max={now} className={input} value={grn.date} onChange={(e) => setGrn({ ...grn, date: e.target.value })} /></Field>
            <Field l="GRN number"><input className={input} value={grn.no} onChange={(e) => setGrn({ ...grn, no: e.target.value })} /></Field>
            <Field l={`GRN value (₹, what ${on.short} will pay)`}><input required type="number" min="0.01" step="0.01" className={input} value={grn.value} onChange={(e) => setGrn({ ...grn, value: e.target.value })} /></Field>
            <Field l="Units received"><input type="number" min="0" step="any" className={input} value={grn.units} onChange={(e) => setGrn({ ...grn, units: e.target.value })} /></Field>
            <Field l={hasSlip ? 'New GRN slip (keeps the old one too)' : 'GRN slip'} className="sm:col-span-2"><input required={!hasSlip} type="file" accept=".pdf,.xlsx,.xls,image/*" className={input} onChange={(e) => setSlip(e.target.files?.[0] ?? null)} /></Field>
            <div className="flex items-center gap-3 sm:col-span-2"><button className={primary} disabled={busy}>Save GRN</button>{mode === 'grn' && <button type="button" className={ghost} onClick={() => setMode(null)}>Keep as it was</button>}{grn.date && <span className={cn('text-xs', muted)}>Payment will be due {day(dueDate(grn.date, p.paymentDays))}</span>}</div>
          </form>
        )}
      </div>

      {i.grn && (
        <div className={sub}>
          <h4 className={label}>Payment</h4>
          <p className={cn('mb-3 text-sm', strong)}>Due {day(i.dueOn)}{m.outstanding > 0 && late > 0 && <span className="text-red-600 dark:text-red-400"> ({late} day{late === 1 ? '' : 's'} late)</span>} · received {rs(m.paid)} · {m.outstanding > 0 ? `pending ${rs(m.outstanding)}` : m.deducted > 1 ? `closed, ${rs(m.deducted)} deducted` : 'fully paid'}</p>
          {i.receipts.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-2 text-sm dark:border-white/5">
              <span className={strong}>{day(r.date)} · {rs(r.amount)}{r.utr && ` · UTR ${r.utr}`}<span className={cn('block text-xs', muted)}>{[r.note, r.settles && 'closes the invoice', `by ${r.by}`].filter(Boolean).join(' · ')}</span></span>
              <button aria-label="Remove this payment" className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Remove the payment of ${rs(r.amount)}?`)) void act({ action: 'removeReceipt', invoiceId: i.id, id: r.id }, 'Payment removed'); }}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {m.outstanding > 0 && (
            <form onSubmit={savePay} className="mt-2 grid gap-3 sm:grid-cols-2">
              <Field l="Received on"><input required type="date" max={now} className={input} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
              <Field l="Amount received (₹)"><input required type="number" min="0.01" step="0.01" className={input} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
              <Field l="UTR"><input className={input} value={pay.utr} onChange={(e) => setPay({ ...pay, utr: e.target.value })} /></Field>
              <Field l="Note"><input className={input} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></Field>
              {short && <label className={cn('flex items-center gap-2 text-sm sm:col-span-2', strong)}><input type="checkbox" checked={pay.settles} onChange={(e) => setPay({ ...pay, settles: e.target.checked })} /> {on.short} deducted the rest ({rs(Math.round((m.outstanding - Number(pay.amount)) * 100) / 100)}). Close this invoice.</label>}
              <div className="flex flex-wrap gap-2 sm:col-span-2"><button className={primary} disabled={busy}>Save payment</button>{canEscalate && mode !== 'escalate' && <button type="button" className={ghost} onClick={() => setMode('escalate')}><Send className="h-4 w-4" /> {byMail ? (i.escalation?.count ? 'Escalate again' : 'Escalate to Flipkart Minutes') : `Raised with ${on.short}${i.escalation?.count ? ' again' : ''}`}</button>}</div>
            </form>
          )}
          {i.escalation?.at && <p className={cn('mt-3 text-xs', muted)}>{byMail ? 'Escalated' : 'Raised'} {when(i.escalation.at)} by {i.escalation.by} {byMail ? `to ${i.escalation.to.join(', ')}` : raisedAt(i.escalation.to.join(', '))}{i.escalation.count > 1 && ` (${i.escalation.count} times)`}</p>}
          {mode === 'escalate' && canEscalate && !byMail && (
            <div className="mt-3 space-y-3 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
              <p className={cn('text-sm', strong)}>{platformOf(p.platform) === 'BLINKIT' ? 'Blinkit takes payment queries only on its Partners Biz portal, not by mail.' : `Raise this payment ${raisedAt(on.raise)}.`}<span className={cn('block text-xs', muted)}>Raise it {platformOf(p.platform) === 'BLINKIT' ? 'there' : 'with them'} for PO {p.poNo}, invoice {i.no} ({rs(m.outstanding)} pending, due {day(i.dueOn)}), then mark it here. Desk sends nothing to {on.short}.</span></p>
              <div className="flex gap-2"><button className={primary} disabled={busy} onClick={() => void act({ action: 'escalate', invoiceId: i.id }, `Marked as raised with ${on.short}`)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} I have raised it</button><button className={ghost} onClick={() => setMode(null)}>Not now</button></div>
            </div>
          )}
          {mode === 'escalate' && mail && (
            <div className="mt-3 space-y-3 rounded-lg border border-red-200 p-3 dark:border-red-500/30">
              {contacts.length ? <>
                <p className={cn('text-sm', strong)}>To: {contacts.join(', ')}<span className={cn('block text-xs', muted)}>Copy: info@backboneindia.com and Waseem. Subject: {mail.subject}</span></p>
                <iframe title="The mail" sandbox="" srcDoc={mail.html} className="h-80 w-full rounded border border-gray-200 bg-white dark:border-white/10" />
                <div className="flex gap-2"><button className={primary} disabled={busy} onClick={() => void act({ action: 'escalate', invoiceId: i.id }, 'Escalation sent')}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send this mail</button><button className={ghost} onClick={() => setMode(null)}>Not now</button></div>
              </> : <p className={cn('text-sm', strong)}>No Flipkart Minutes contact is saved yet. Close this and use Escalation contacts first.</p>}
            </div>
          )}
        </div>
      )}
    </div>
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
        <p className={cn('text-xs', muted)}>Blinkit and First Club need no contact here: a Blinkit payment query is raised on the Partners Biz portal and a First Club one with its team, and Afaq and Waseem are reminded to do it.</p>
        {may ? <button className={primary} disabled={busy}>Save</button> : <p className={cn('text-sm', muted)}>Only an admin or Waseem can change this.</p>}
        {s.updatedByName && <p className={cn('text-xs', muted)}>Last changed by {s.updatedByName}</p>}
      </form>
    </Dialog>
  );
}
