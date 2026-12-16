'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ExternalLink, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type { KamHome } from '@/lib/kamHomeData';
import type { WalletView } from '@/lib/kamHome';
import { QUIET_DAYS, type AlertStatus } from '@/lib/brandAlerts';
import { useAuth } from '@/hooks/useAuth';
import { useTaskPanelStore } from '@/store/useTaskPanelStore';

type Brand = KamHome['brands'][number];
type Item = Brand['signals'][number];
export type AlertFilter = 'bad' | 'warn' | 'all';

const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-gray-100 dark:hover:bg-white/5';
const main = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50';
const input = 'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-white/15 dark:bg-surface-dark-2 dark:text-white';
const AREA: Record<string, string> = { sales: 'Sales', ads: 'Ads', plan: 'Plan', stock: 'Stock', wallet: 'Ads balance', data: 'Data' };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

async function send(url: string, method: string, body: object) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : 'Could not save. Try again.');
  return j.data;
}

/**
 * Opened from the red and amber numbers next to a brand: its alerts, each with what can be updated on the spot (the ads
 * balance, stock on the way, the plan sheet), a note of what is being done, and a task for the KAM or yourself.
 */
export function AlertsDialog({ b, start, refreshing, onClose, onSaved, onRefresh, walletEditor }: {
  b: Brand; start: AlertFilter; refreshing: boolean; onClose: () => void; onSaved: () => void; onRefresh: () => void;
  walletEditor: (w: WalletView) => React.ReactNode;
}) {
  const [filter, setFilter] = useState<AlertFilter>(start);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  const alerts = b.signals.filter((s) => s.tone !== 'good');
  const live = alerts.filter((s) => !s.handled), handled = alerts.filter((s) => s.handled);
  const count = (t: AlertFilter) => (t === 'all' ? live.length : live.filter((s) => s.tone === t).length);
  const shown = live.filter((s) => filter === 'all' || s.tone === filter), quiet = handled.filter((s) => filter === 'all' || s.tone === filter);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:py-10" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={`Alerts for ${b.name}`} className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-surface-dark-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">{b.name}: alerts</h2>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-violet-300/60">{b.kam ? `KAM ${b.kam}. ` : ''}Update one here and it leaves the count for {QUIET_DAYS} days once handled. It comes back if the figures still show it.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5"><X className="size-4" /></button>
        </div>
        <div className="mt-4 flex gap-1">
          {([['bad', 'Act today'], ['warn', 'To check'], ['all', 'All']] as [AlertFilter, string][]).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn('rounded-lg px-3 py-1.5 text-sm font-medium', filter === k ? 'bg-brand text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10')}>{l} ({count(k)})</button>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-3">
          {shown.map((s) => <AlertItem key={s.key} s={s} b={b} refreshing={refreshing} onClose={onClose} onSaved={onSaved} onRefresh={onRefresh} walletEditor={walletEditor} />)}
          {!shown.length && <p className="rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-white/10">Nothing open here.</p>}
          {quiet.length > 0 && <h3 className="mt-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-violet-300/55">Handled</h3>}
          {quiet.map((s) => <AlertItem key={s.key} s={s} b={b} refreshing={refreshing} onClose={onClose} onSaved={onSaved} onRefresh={onRefresh} walletEditor={walletEditor} />)}
        </div>
      </div>
    </div>, document.body);
}

function AlertItem({ s, b, refreshing, onClose, onSaved, onRefresh, walletEditor }: { s: Item; b: Brand; refreshing: boolean; onClose: () => void; onSaved: () => void; onRefresh: () => void; walletEditor: (w: WalletView) => React.ReactNode }) {
  const { user } = useAuth();
  const openPanel = useTaskPanelStore((st) => st.openTask);
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; humanId: string; existing?: boolean } | null>(null);
  const wallet = s.area === 'wallet' ? b.wallets.find((w) => w.platform === s.platform) : undefined;
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const update = (status: AlertStatus) => run(async () => {
    await send('/api/my-brands/alerts', 'POST', { brand: b.slug, key: s.key, title: s.title, tone: s.tone, status, note: status === 'OPEN' ? '' : note });
    toast.success(status === 'HANDLED' ? 'Marked as handled' : status === 'OPEN' ? 'Open again' : 'Update saved'); setNote(''); onSaved();
  });
  const task = (assigneeId: string) => run(async () => {
    const due = new Date(Date.now() + 86400e3); due.setUTCHours(12, 30, 0, 0);
    const t = await send('/api/tasks', 'POST', {
      fromAlert: true,
      title: `${b.name}${s.platform ? ` · ${s.platform}` : ''}: ${s.title}`.slice(0, 200), clientId: b.clientId, assigneeId, priority: s.tone === 'bad' ? 'P1' : 'P2', dueDate: due.toISOString(), estimatedHours: 0, estimatedMinutes: 30,
      description: `${s.detail}${s.action ? `\n\nSuggested: ${s.action}` : ''}${note.trim() ? `\n\nNote: ${note.trim()}` : ''}\n\nMade from the alert on My Brands.`,
    });
    if (t.existing) toast(`${t.humanId} is already open for this${t.assignee?.name ? `, with ${t.assignee.name}` : ''}.`);
    setMade(t);
  });

  return (
    <div className={cn('rounded-xl border border-l-4 border-gray-200 p-4 dark:border-white/10', s.handled ? 'border-l-emerald-500 opacity-80' : s.tone === 'bad' ? 'border-l-red-500' : 'border-l-amber-400')}>
      <p className="text-xs font-medium text-gray-500 dark:text-violet-300/60">{[AREA[s.area] ?? s.area, s.platform].filter(Boolean).join(' · ')}</p>
      <p className="mt-0.5 text-sm font-semibold text-gray-900 dark:text-white">{s.title}</p>
      <p className="text-sm text-gray-600 dark:text-violet-200/70">{s.detail}</p>
      {/* the wallet hint points at the table on the page; here the boxes are right below it */}
      {s.action && !s.handled && !wallet && <p className="mt-1 text-sm text-gray-800 dark:text-gray-100">What to do: {s.action}</p>}
      {s.update && <p className="mt-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:bg-white/5 dark:text-violet-100/85"><b>{s.update.status === 'HANDLED' ? 'Handled' : 'Being worked on'}</b> by {s.update.byName}, {when(s.update.at)}: {s.update.note}</p>}

      {s.handled ? (
        <button type="button" disabled={busy} onClick={() => void update('OPEN')} className={cn(btn, 'mt-3')}>Open it again</button>
      ) : (
        <>
          {wallet && <div className="mt-3">{walletEditor(wallet)}</div>}
          {s.area === 'stock' && <StockUpdate b={b} out={/out of stock/i.test(s.title)} onSaved={onSaved} />}
          {s.area === 'plan' && b.plan.sheetUrl && (
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={b.plan.sheetUrl} target="_blank" rel="noreferrer" className={btn}>Open the plan sheet <ExternalLink className="size-3" /></a>
              <button type="button" disabled={refreshing} onClick={onRefresh} className={btn}>{refreshing && <Loader2 className="size-3 animate-spin" />}{refreshing ? 'Reading the sheet…' : 'I filled it, read it again'}</button>
            </div>
          )}
          <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-label={`Update on ${s.title}`} placeholder="What did you do, or what is happening?" className={cn(input, 'mt-3 w-full')} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || note.trim().length < 3} onClick={() => void update('HANDLED')} className={main}><Check className="size-3.5" /> Mark as handled</button>
            <button type="button" disabled={busy || note.trim().length < 3} onClick={() => void update('WORKING')} className={btn}>Save, still working on it</button>
            {made ? <button type="button" onClick={() => { onClose(); openPanel(made.id); }} className={btn}>{made.humanId} {made.existing ? 'already open, see it' : 'made, open it'}</button> : b.clientId && (
              <>
                {b.kamId && b.kamId !== user?.id && <button type="button" disabled={busy} onClick={() => void task(b.kamId!)} className={btn}>Task for {b.kam?.split(' ')[0]}</button>}
                {user?.id && <button type="button" disabled={busy} onClick={() => void task(user.id)} className={btn}>Task for me</button>}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** The products behind a stock alert, each with a box for the units already on the way (they count as cover). */
function StockUpdate({ b, out, onSaved }: { b: Brand; out: boolean; onSaved: () => void }) {
  const lines = b.stock.lines.filter((l) => l.state === (out ? 'out' : 'low') && l.perDay > 0);
  return (
    <div className="mt-3 flex flex-col gap-2">
      {lines.slice(0, 8).map((l) => <StockLine key={`${l.platform}|${l.sku}`} brand={b.slug} l={l} onSaved={onSaved} />)}
      {lines.length > 8 && <p className="text-xs text-gray-500">{lines.length - 8} more under the brand&apos;s Inventory health tab.</p>}
    </div>
  );
}

function StockLine({ brand, l, onSaved }: { brand: string; l: Brand['stock']['lines'][number]; onSaved: () => void }) {
  const [qty, setQty] = useState(''), [kind, setKind] = useState('IN_TRANSIT'), [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await send('/api/my-brands/inbound', 'POST', { brand, platform: l.platform, sku: l.sku, product: l.product.slice(0, 200), qty, kind }); toast.success('Stock on the way saved'); setQty(''); onSaved(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="rounded-lg bg-gray-50 p-2.5 dark:bg-white/5">
      <p className="truncate text-sm text-gray-900 dark:text-white" title={l.product}>{l.product}</p>
      <p className="text-xs text-gray-500 dark:text-violet-300/60">{l.platform} · {l.stock} in hand · {l.inbound} on the way · sells {l.perDay.toFixed(1)} a day{l.reorder ? ` · needs ${l.reorder} more` : ''}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} placeholder="Units on the way" aria-label={`Units on the way for ${l.product}`} className={cn(input, 'w-36')} />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Where the stock is" className={input}><option value="IN_TRANSIT">In transit</option><option value="APPOINTMENT">Appointment booked</option><option value="OPEN_PO">Open PO</option></select>
        <button type="button" disabled={busy || !Number(qty)} onClick={() => void save()} className={btn}>Save</button>
      </div>
    </div>
  );
}
