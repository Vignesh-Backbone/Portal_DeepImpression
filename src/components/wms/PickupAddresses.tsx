'use client';

/**
 * Shiprocket may hold more than one pickup address (ours and, say, the brand's own). Lists them with how many orders
 * of the last 30 days left from each, and lets an admin tick the one(s) that are our warehouse: orders from the others
 * are not pulled, and waiting ones from them are left out.
 */
import { useState } from 'react';
import { Loader2, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { postForm } from '@/components/wms/BookShipment';
import { cn } from '@/lib/utils';

interface Pickup { name: string; address: string; city: string; state: string; pincode: string; orders: number; known: boolean }
const ghost = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-violet-200 dark:hover:bg-white/5';
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50';
const muted = 'text-gray-500 dark:text-violet-300/55';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function PickupAddresses({ ours, admin, onSaved }: { ours: string[]; admin: boolean; onSaved: () => void }) {
  const [list, setList] = useState<Pickup[] | null>(null), [picked, setPicked] = useState<string[]>(ours), [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { const r = await postForm<{ list: Pickup[]; ours: string[] }>('/api/wms/pool', { action: 'shiprocket-pickups' }); setList(r.list); setPicked(r.ours); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!picked.length && !window.confirm('No address ticked: orders from every pickup address will be pulled. Save?')) return;
    setBusy(true);
    try {
      const r = await postForm<{ pull: { shiprocket: { leftOut?: number; added?: number } | { skipped: string } } }>('/api/wms/pool', { action: 'shiprocket-pickups-save', names: picked });
      const p = r.pull.shiprocket;
      toast.success('leftOut' in p ? `Saved. ${p.leftOut ?? 0} waiting order line${p.leftOut === 1 ? '' : 's'} from other addresses left out.` : 'Saved.');
      onSaved();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const changed = list && (picked.length !== ours.length || picked.some((p) => !ours.some((o) => same(o, p))));

  return (
    <div className="mt-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-gray-800 dark:text-gray-100">
          <MapPin className="mr-1 inline h-4 w-4" />Pickup address: {ours.length ? <b>{ours.join(', ')}</b> : <span className="text-amber-700 dark:text-amber-300">not chosen, orders from every Shiprocket pickup address are pulled</span>}
        </p>
        <button className={ghost} disabled={busy} onClick={load}>{busy && !list ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{list ? 'Refresh' : 'Show pickup addresses'}</button>
      </div>
      {list && (
        <div className="mt-2 flex flex-col gap-2">
          {list.length === 0 && <p className={muted}>Shiprocket returned no pickup addresses.</p>}
          {list.map((p) => {
            const on = picked.some((x) => same(x, p.name));
            return (
              <label key={p.name} className={cn('flex items-start gap-2 rounded-lg border p-2', on ? 'border-brand bg-brand/5' : 'border-gray-200 dark:border-white/10')}>
                <input type="checkbox" className="mt-1" disabled={!admin || busy} checked={on} onChange={(e) => setPicked((x) => e.target.checked ? [...x, p.name] : x.filter((y) => !same(y, p.name)))} />
                <span>
                  <span className="font-medium text-gray-900 dark:text-white">{p.name}</span>
                  <span className={cn('ml-2 text-xs', muted)}>{p.orders} order{p.orders === 1 ? '' : 's'} in the last 30 days</span>
                  <span className={cn('block text-xs', muted)}>{p.known ? [p.address, p.city, p.state, p.pincode].filter(Boolean).join(', ') : 'Named on orders, but no longer in the Shiprocket pickup list.'}</span>
                </span>
              </label>
            );
          })}
          {admin ? (
            <div className="flex items-center gap-2">
              <button className={primary} disabled={busy || !changed} onClick={save}>Save: these are our warehouse</button>
              <span className={cn('text-xs', muted)}>Orders from unticked addresses are not pulled; waiting ones from them are left out (no stock taken).</span>
            </div>
          ) : <p className={cn('text-xs', muted)}>Only an admin can change which address is ours.</p>}
        </div>
      )}
    </div>
  );
}
