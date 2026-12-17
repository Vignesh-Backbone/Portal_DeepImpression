import { redirect } from 'next/navigation';
import { buildPool, CHANNELS, channelPlatform, forPlatforms, STATUS_LABEL } from '@/lib/wms/pool';
import { MovementsReport } from '@/components/wms/MovementsReport';
import { UnsellableTable } from '@/components/wms/StockActions';
import { readBook } from '@/lib/wms/poolSheet';
import { poolViewer } from '@/lib/wms/poolAccess';
import { Docs } from '@/components/wms/BookShipment';
import { Frame, Message } from '../Frame';
import { AddProduct, Booking, CancelInward, CancelPlan, Sending } from './Booking';
import { DailyTable } from '@/components/wms/DailyTable';

export const dynamic = 'force-dynamic';

const n = (v: number) => v.toLocaleString('en-IN');
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d);
const TONE: Record<string, string> = { PLANNED: 'bg-amber-100 text-amber-900', DISPATCHED: 'bg-sky-100 text-sky-900', DELIVERED: 'bg-emerald-100 text-emerald-900', CANCELLED: 'bg-gray-100 text-gray-600', EXPECTED: 'bg-amber-100 text-amber-900', RECEIVED: 'bg-emerald-100 text-emerald-900' };

/** A client contact's own stock: what is set aside for their platforms, what is blocked in their shipment plans, and each shipment up to its delivery GRN. */
export default async function ClientWarehousePage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const v = await poolViewer(as);
  if (!v.viewer) {
    if (v.reason === 'signed-out') redirect('/login');
    return <Message title="No warehouse to show" text={v.reason === 'forbidden' ? 'This page is for clients.' : 'Your login has no stock in the Backbone warehouse. Please contact your Backbone account manager.'} />;
  }
  const { viewer, platforms } = v;
  const book = await readBook().catch(() => null);
  if (!book) return <Frame viewer={viewer} at="warehouse"><Message title="The warehouse is not available right now" text="Please try again in a few minutes." /></Frame>;
  const whole = buildPool(book);
  const pool = forPlatforms(whole, platforms);
  const catalogue = whole.items.map((i) => ({ code: i.code, name: i.name }));
  const brands = [...new Set(whole.items.map((i) => i.brand).filter(Boolean))];
  const myChannels = Object.keys(CHANNELS).filter((c) => pool.platforms.includes(channelPlatform(whole.platforms, c)));
  const mine = whole.items.filter((i) => i.review === 'CLIENT');
  const q = viewer.preview ? `?as=${encodeURIComponent(viewer.client.id)}` : '';
  const open = pool.shipments.filter((s) => s.status === 'PLANNED' || s.status === 'DISPATCHED');
  const totals = pool.items.reduce((t, i) => ({ allocated: t.allocated + i.allocated, blocked: t.blocked + i.blocked }), { allocated: 0, blocked: 0 });

  return (
    <Frame viewer={viewer} at="warehouse">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Warehouse</h1>
      <p className="mt-1 text-sm text-gray-600">Stock set aside for {pool.platforms.join(', ') || 'your platforms'} in the Backbone warehouse.</p>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Allocated to you', n(totals.allocated)], ['Blocked in shipment plans', n(totals.blocked)], ['Free to plan', n(totals.allocated - totals.blocked)], ['Shipments in progress', n(open.length)]].map(([a, b]) => <div key={a} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs uppercase tracking-wide text-gray-500">{a}</p><p className="mt-1 text-2xl font-semibold text-gray-900">{b}</p></div>)}
      </div>

      <div className="mt-6 space-y-3"><Booking items={pool.items} platforms={pool.platforms} entities={pool.entities} preview={viewer.preview} /><Sending items={catalogue} entities={pool.entities} platforms={pool.platforms} brands={brands} preview={viewer.preview} /><AddProduct brands={brands} preview={viewer.preview} /></div>
      {mine.length > 0 && <p className="mt-3 text-xs text-gray-500">Products added by your team and waiting for Backbone to check: {mine.map((i) => `${i.name} (${i.code})`).join(', ')}.</p>}

      <h2 className="mt-8 text-base font-semibold text-gray-900">Your stock</h2>
      {pool.items.length === 0 ? <p className="mt-3 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">No stock has been allocated to your platform yet.</p> : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500"><th className="px-4 py-2 font-medium">Product</th>{pool.platforms.length > 1 && <th className="px-4 py-2 font-medium">Platform</th>}<th className="px-4 py-2 text-right font-medium">Allocated</th><th className="px-4 py-2 text-right font-medium">Blocked in plans</th><th className="px-4 py-2 text-right font-medium">Free to plan</th></tr></thead>
            <tbody>
              {pool.items.flatMap((i) => Object.entries(i.platforms).filter(([, p]) => p.allocated || p.blocked).map(([name, p]) => (
                <tr key={`${i.code}-${name}`} className="border-b border-gray-100 last:border-0">
                  <td className="px-4 py-2.5"><p className="font-medium text-gray-900">{i.name}</p><p className="text-xs text-gray-500">{i.code}{i.expected > 0 && ` · ${n(i.expected)} more on the way to the warehouse`}</p></td>
                  {pool.platforms.length > 1 && <td className="px-4 py-2.5 text-gray-700">{name}</td>}
                  <td className="px-4 py-2.5 text-right text-gray-900">{n(p.allocated)}</td>
                  <td className="px-4 py-2.5 text-right text-amber-700">{p.blocked ? n(p.blocked) : '–'}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-gray-900">{n(p.free)}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="mt-8 text-base font-semibold text-gray-900">Your shipments</h2>
      {pool.shipments.length === 0 ? <p className="mt-3 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">No shipments yet.</p> : (
        <div className="mt-3 space-y-3">
          {pool.shipments.map((s) => (
            <div key={s.no} className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">{s.no}<span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[s.status] ?? 'bg-gray-100 text-gray-700'}`}>{STATUS_LABEL[s.status] ?? s.status}</span><span className="text-xs font-normal text-gray-500">{[s.platform, s.entity].filter(Boolean).join(' · ')}</span></p>
                  <p className="mt-1 text-xs text-gray-500">{[s.po && `PO ${s.po}`, s.invoiceNo && `Invoice ${s.invoiceNo}`, s.shipTo && `to ${s.shipTo}`, s.appointmentDate && `appointment ${day(s.appointmentDate)}`].filter(Boolean).join(' · ')}</p>
                  <p className="mt-0.5 text-xs text-gray-500">{[s.plannedOn && `booked ${day(s.plannedOn)}`, s.dispatchedOn && `dispatched ${day(s.dispatchedOn)}`, s.deliveredOn && `delivered ${day(s.deliveredOn)}`, s.grnNo && `GRN ${s.grnNo}`].filter(Boolean).join(' · ')}</p>
                </div>
                {s.status === 'PLANNED' && !viewer.preview && <CancelPlan no={s.no} units={s.units} />}
              </div>
              <ul className="mt-3 divide-y divide-gray-100 text-sm">
                {s.lines.map((l) => <li key={l.code} className="flex flex-wrap justify-between gap-2 py-1.5"><span className="text-gray-700">{l.name || l.code} <span className="text-xs text-gray-500">{l.code}</span></span><span className="font-medium text-gray-900">{n(l.planned)}{l.received != null && <span className={`ml-2 text-xs font-normal ${l.received < l.dispatched ? 'text-red-600' : 'text-emerald-700'}`}>received {n(l.received)}</span>}</span></li>)}
              </ul>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><Docs s={s} base={`/api/client/warehouse/file${q}`} /><span className="text-xs text-gray-500">{n(s.units)} units</span></div>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-8 text-base font-semibold text-gray-900">Stock sent to the Backbone warehouse</h2>
      {pool.inwards.filter((w) => w.status !== 'CANCELLED').length === 0 ? <p className="mt-3 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Nothing has been sent yet.</p> : (
        <div className="mt-3 space-y-3">
          {pool.inwards.filter((w) => w.status !== 'CANCELLED').slice(0, 30).map((w) => (
            <div key={w.no} className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">{w.no}<span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[w.status] ?? 'bg-gray-100 text-gray-700'}`}>{STATUS_LABEL[w.status] ?? w.status}</span></p>
                  <p className="mt-1 text-xs text-gray-500">{[w.supplier, w.invoiceNo && `Invoice ${w.invoiceNo}`, w.expectedOn && `expected ${day(w.expectedOn)}`, w.receivedOn && `received ${day(w.receivedOn)}`, w.grnNo && `GRN ${w.grnNo}`, w.transporter, w.tracking && `LR ${w.tracking}`].filter(Boolean).join(' · ')}</p>
                </div>
                {w.status === 'EXPECTED' && !viewer.preview && <CancelInward no={w.no} />}
              </div>
              <ul className="mt-3 divide-y divide-gray-100 text-sm">
                {w.lines.map((l) => <li key={l.code} className="flex flex-wrap justify-between gap-2 py-1.5"><span className="text-gray-700">{l.name || l.code} <span className="text-xs text-gray-500">{l.code}</span></span><span className="font-medium text-gray-900">{n(l.invoiced)} sent{w.status === 'RECEIVED' && <span className={`ml-2 text-xs ${l.received < l.invoiced ? 'text-red-600' : 'text-emerald-700'}`}>{n(l.received)} received{l.unsellable > 0 && `, ${n(l.unsellable)} unsellable`}</span>}</span></li>)}
              </ul>
            </div>
          ))}
        </div>
      )}

      {pool.items.some((i) => i.unsellable > 0) && <>
        <h2 className="mt-8 text-base font-semibold text-gray-900">Damaged and returns</h2>
        <p className="mt-1 text-sm text-gray-600">Units of your platforms that cannot be sold now: damaged, or returned and waiting for the Backbone team to inspect them. Good units go back to your stock after inspection.</p>
        <div className="mt-3"><UnsellableTable pool={pool} /></div>
      </>}

      <h2 className="mt-8 text-base font-semibold text-gray-900">Stock movements</h2>
      <p className="mt-1 text-sm text-gray-600">Every movement in and out of your locations: inwards, moves, dispatches, damage, returns and inspections. Filter it and download it as a report.</p>
      <div className="mt-3"><MovementsReport moves={pool.movements} fileName="backbone-warehouse-movements" /></div>

      {myChannels.length > 0 && <>
        <h2 className="mt-8 text-base font-semibold text-gray-900">Daily dispatches</h2>
        <p className="mt-1 text-sm text-gray-600">{myChannels.join(', ')} orders sent out by the Backbone warehouse each day.</p>
        <div className="mt-3"><DailyTable dispatches={pool.dispatches} channels={myChannels} /></div>
      </>}
    </Frame>
  );
}
