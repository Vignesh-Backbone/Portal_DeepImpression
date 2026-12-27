import Link from 'next/link';
import { Download } from 'lucide-react';
import type { AmazonAccount, SellerView, VendorView } from '@/lib/amazon/sp/view/data';
import { count, money, pct, shortDay } from '@/lib/amazon/sp/view/shape';

// What the client's Amazon page draws for a seller account and for a vendor account. No data loading here.

const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-gray-500', td = 'px-3 py-2.5 align-top text-sm text-gray-800', num = 'text-right tabular-nums';
export const card = 'rounded-xl border border-gray-200 bg-white';
export const TABS = { products: 'Products', orders: 'Orders', returns: 'Returns' } as const;
export type Tab = keyof typeof TABS;

function Tile({ label, value, delta, sub, lowerIsBetter }: { label: string; value: string; delta?: number | null; sub?: string; lowerIsBetter?: boolean }) {
  const good = delta == null ? null : (delta >= 0) !== !!lowerIsBetter;
  return (
    <div className={`${card} p-4`}>
      <p className="text-[11px] uppercase tracking-wider text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{value || '0'}</p>
      {delta != null && Math.abs(delta) >= 0.05 ? <p className={`text-xs tabular-nums ${good ? 'text-emerald-700' : 'text-red-600'}`}>{delta > 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}% <span className="text-gray-500">vs the days before</span></p> : <p className="text-xs text-gray-500">{sub ?? ' '}</p>}
    </div>
  );
}

/** One bar a day. Each bar carries its own figure for a mouse or a screen reader. */
function Bars({ points, label, format }: { points: { date: string; value: number }[]; label: string; format: (n: number) => string }) {
  const max = Math.max(...points.map((p) => p.value), 1), w = 100 / Math.max(points.length, 1);
  const ticks = points.length > 2 ? [points[0], points[Math.floor(points.length / 2)], points[points.length - 1]] : points;
  return (
    <div className={`${card} mt-4 p-4`}>
      <div className="flex items-baseline justify-between"><h2 className="text-sm font-semibold text-gray-900">{label}</h2><p className="text-xs text-gray-500">Highest day {format(max)}</p></div>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-3 h-36 w-full" role="img" aria-label={`${label}, ${points.length} days`}>
        {points.map((p, i) => <rect key={p.date} x={i * w + w * 0.12} y={30 - (p.value / max) * 29} width={w * 0.76} height={Math.max((p.value / max) * 29, p.value > 0 ? 0.4 : 0)} fill="#2B246D"><title>{`${shortDay(p.date)}: ${format(p.value)}`}</title></rect>)}
      </svg>
      <div className="mt-1 flex justify-between border-t border-gray-200 pt-1 text-[11px] text-gray-500">{ticks.map((t) => <span key={t.date}>{shortDay(t.date)}</span>)}</div>
    </div>
  );
}

const Get = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-[#2B246D]/50 hover:text-[#2B246D]"><Download className="h-3.5 w-3.5" /> {children}</a>
);
export const Empty = ({ children }: { children: React.ReactNode }) => <p className={`${card} mt-4 p-6 text-sm text-gray-600`}>{children}</p>;
const Product = ({ name, asin, sku }: { name: string | null; asin: string | null; sku?: string | null }) => (
  <><span className="line-clamp-2 max-w-md text-gray-900">{name ?? asin ?? sku}</span><span className="block text-xs text-gray-500">{[asin, sku].filter(Boolean).join(' · ')}</span></>
);

export function Seller({ v, a, tab, link, file }: { v: SellerView; a: AmazonAccount; tab: Tab; link: (o: { tab?: Tab }) => string; file: (kind: string) => string }) {
  const m = (n: number | null) => money(n, a.currency);
  const peak = v.orders.hours.indexOf(Math.max(...v.orders.hours));
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Sales" value={m(v.now.revenue)} delta={v.delta.revenue} />
        <Tile label="Units ordered" value={count(v.now.units)} delta={v.delta.units} />
        <Tile label="Orders" value={count(v.orders.count)} sub={v.orders.cancelled ? `${count(v.orders.cancelled)} more cancelled` : 'none cancelled'} />
        <Tile label="Visits" value={count(v.now.sessions)} delta={v.delta.sessions} />
        <Tile label="Units per 100 visits" value={v.conversion == null ? '' : v.conversion.toFixed(1)} sub="conversion" />
        <Tile label="Units returned" value={count(v.returns.units)} sub={v.returns.rate == null ? undefined : `${pct(v.returns.rate)} of units ordered`} />
      </div>
      {v.daysWithData < v.range.days && <p className="mt-3 text-xs text-gray-500">Amazon has sent {v.daysWithData} of these {v.range.days} days so far{v.daysWithData < v.range.days && a.historyFrom && a.historyFrom > v.range.from ? `; this account's history starts on ${shortDay(a.historyFrom)}` : ''}. The rest fill in by themselves.</p>}
      <Bars label="Sales by day" points={v.days.map((d) => ({ date: d.date, value: d.revenue }))} format={(n) => m(n)} />
      <div className="mt-2 flex justify-end"><Get href={file('daily')}>Daily sales</Get></div>

      <nav className="mt-6 flex items-center gap-1 border-b border-gray-200" aria-label="Tables">
        {(Object.keys(TABS) as Tab[]).map((t) => <Link key={t} href={link({ tab: t })} scroll={false} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${t === tab ? 'border-[#2B246D] text-[#2B246D]' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{TABS[t]}</Link>)}
      </nav>

      {tab === 'products' && (!v.products.length ? <Empty>Sales by product show here as soon as Amazon sends the first days.</Empty> : <>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-600">{count(v.products.length)} product{v.products.length === 1 ? '' : 's'} with a sale or a visit{v.stockDay ? `. Stock at Amazon as of ${shortDay(v.stockDay)}.` : '.'}</p><Get href={file('products')}>Products</Get></div>
        <div className={`${card} mt-3 overflow-x-auto`}>
          <table className="w-full min-w-[920px]">
            <thead><tr>{['Product', 'Units', 'Sales', 'Visits', 'Page views', 'Units per 100 visits', 'Buy box', 'Price', 'Stock at Amazon'].map((h, i) => <th key={h} className={`${th} ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>{v.products.slice(0, 200).map((p) => (
              <tr key={p.asin} className="border-t border-gray-100">
                <td className={td}><Product name={p.name} asin={p.asin} sku={p.sku} /></td>
                <td className={`${td} ${num}`}>{count(p.units)}</td><td className={`${td} ${num}`}>{m(p.revenue)}</td><td className={`${td} ${num}`}>{count(p.sessions)}</td><td className={`${td} ${num}`}>{count(p.pageViews)}</td>
                <td className={`${td} ${num}`}>{p.conversion == null ? '' : p.conversion.toFixed(1)}</td><td className={`${td} ${num}`}>{pct(p.buyBox, 0)}</td><td className={`${td} ${num}`}>{m(p.price)}</td>
                <td className={`${td} ${num}`}>{p.stock == null ? <span className="text-gray-400">Not at Amazon</span> : <>{count(p.stock)}{p.inbound ? <span className="block text-xs text-gray-500">{count(p.inbound)} on the way</span> : null}</>}</td>
              </tr>))}</tbody>
          </table>
        </div>
        {v.products.length > 200 && <p className="mt-2 text-xs text-gray-500">The top 200 by sales are shown. The download has all {count(v.products.length)}.</p>}
      </>)}

      {tab === 'orders' && (!v.orders.rows.length ? <Empty>No orders in these days yet.</Empty> : <>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Orders" value={count(v.orders.count)} sub={`${count(v.orders.units)} units, ${m(v.orders.value)}`} />
          <Tile label="Shipped by Amazon" value={count(v.orders.fba)} sub={`${count(v.orders.count - v.orders.fba)} self-shipped`} />
          <Tile label="Waiting to ship" value={count(v.orders.pending)} sub={v.orders.business ? `${count(v.orders.business)} business orders in all` : undefined} />
          <Tile label="Busiest hour" value={v.orders.units ? `${peak}:00 to ${peak + 1}:00` : ''} sub={v.orders.units ? `${count(v.orders.hours[peak])} units ordered` : undefined} />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className={`${card} overflow-hidden`}>
            <h2 className="px-3 pt-3 text-sm font-semibold text-gray-900">Where orders go</h2>
            <table className="mt-2 w-full"><thead><tr><th className={th}>State</th><th className={`${th} text-right`}>Units</th><th className={`${th} text-right`}>Sales</th></tr></thead>
              <tbody>{v.orders.states.map((s) => <tr key={s.name} className="border-t border-gray-100"><td className={td}>{s.name}</td><td className={`${td} ${num}`}>{count(s.qty)}</td><td className={`${td} ${num}`}>{m(s.value)}</td></tr>)}</tbody></table>
          </div>
          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-600">The newest {count(v.orders.rows.length)} order lines.</p><Get href={file('orders')}>All orders</Get></div>
            <div className={`${card} mt-3 overflow-x-auto`}>
              <table className="w-full min-w-[640px]">
                <thead><tr>{['Date', 'Order', 'Product', 'Units', 'Amount', 'Status'].map((h) => <th key={h} className={`${th} ${/Units|Amount/.test(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
                <tbody>{v.orders.rows.map((o, i) => (
                  <tr key={`${o.orderId}-${o.sku}-${i}`} className="border-t border-gray-100">
                    <td className={`${td} whitespace-nowrap`}>{shortDay(o.date)}</td>
                    <td className={td}><span className="whitespace-nowrap tabular-nums">{o.orderId}</span><span className="block text-xs text-gray-500">{o.channel}{o.place ? ` · ${o.place}` : ''}</span></td>
                    <td className={td}><Product name={o.name} asin={null} sku={o.sku} /></td>
                    <td className={`${td} ${num}`}>{o.qty}</td><td className={`${td} ${num}`}>{m(o.amount)}</td>
                    <td className={td}><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${o.state === 'Cancelled' ? 'bg-gray-100 text-gray-600' : o.state === 'Returned' ? 'bg-red-50 text-red-700' : o.state === 'Pending' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>{o.state}</span></td>
                  </tr>))}</tbody>
              </table>
            </div>
          </div>
        </div>
      </>)}

      {tab === 'returns' && (!v.returns.rows.length ? <Empty>No returns in these days.</Empty> : <>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className={`${card} overflow-hidden`}>
            <h2 className="px-3 pt-3 text-sm font-semibold text-gray-900">Why customers returned</h2>
            <table className="mt-2 w-full"><thead><tr><th className={th}>Reason</th><th className={`${th} text-right`}>Units</th></tr></thead>
              <tbody>{v.returns.reasons.map((r) => <tr key={r.name} className="border-t border-gray-100"><td className={td}>{r.name}</td><td className={`${td} ${num}`}>{count(r.qty)}</td></tr>)}</tbody></table>
          </div>
          <div className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-600">{count(v.returns.units)} unit{v.returns.units === 1 ? '' : 's'} returned{v.returns.rate == null ? '' : `, ${pct(v.returns.rate)} of units ordered`}.</p><Get href={file('returns')}>All returns</Get></div>
            <div className={`${card} mt-3 overflow-x-auto`}>
              <table className="w-full min-w-[620px]">
                <thead><tr>{['Date', 'Product', 'Units', 'Reason', 'Shipped by'].map((h) => <th key={h} className={`${th} ${h === 'Units' ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
                <tbody>{v.returns.rows.map((r, i) => (
                  <tr key={`${r.orderId}-${r.sku}-${i}`} className="border-t border-gray-100">
                    <td className={`${td} whitespace-nowrap`}>{shortDay(r.date)}</td><td className={td}><Product name={r.name} asin={r.asin} sku={r.sku} /></td>
                    <td className={`${td} ${num}`}>{r.qty}</td><td className={td}>{r.reason}</td><td className={`${td} whitespace-nowrap`}>{r.channel}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          </div>
        </div>
      </>)}
    </>
  );
}

export function Vendor({ v, a, file }: { v: VendorView; a: AmazonAccount; file: (kind: string) => string }) {
  const m = (n: number | null) => money(n, a.currency);
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Ordered revenue" value={m(v.now.revenue)} delta={v.delta.revenue} />
        <Tile label="Units ordered" value={count(v.now.units)} delta={v.delta.units} />
        <Tile label="Units shipped" value={count(v.now.shippedUnits)} delta={v.delta.shippedUnits} />
        <Tile label="Page views" value={count(v.now.views)} delta={v.delta.views} />
        <Tile label="Customer returns" value={count(v.now.returnedUnits)} sub="units" />
        <Tile label="Units at Amazon" value={count(v.stockUnits)} sub={v.stockDay ? `${count(v.openPoUnits)} more on open POs` : 'not received yet'} />
      </div>
      <p className="mt-3 text-xs text-gray-500">Amazon publishes vendor numbers a few days late{v.lastDay ? `: the newest day here is ${shortDay(v.lastDay)}` : ''}. Ordered revenue is what customers ordered on Amazon, at Amazon&apos;s selling price.</p>
      <Bars label="Ordered revenue by day" points={v.days.map((d) => ({ date: d.date, value: d.revenue }))} format={(n) => m(n)} />
      <div className="mt-2 flex justify-end"><Get href={file('daily')}>Daily numbers</Get></div>
      {!v.products.length ? <Empty>Sales by product show here as soon as Amazon sends the first days.</Empty> : <>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Products</h2><Get href={file('products')}>Products</Get></div>
        <div className={`${card} mt-3 overflow-x-auto`}>
          <table className="w-full min-w-[820px]">
            <thead><tr>{['Product (ASIN)', 'Units ordered', 'Ordered revenue', 'Units shipped', 'Customer returns', 'Page views', 'Units per 100 views', 'Units at Amazon'].map((h, i) => <th key={h} className={`${th} ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>{v.products.slice(0, 200).map((p) => (
              <tr key={p.asin} className="border-t border-gray-100">
                <td className={`${td} tabular-nums`}><a href={`https://www.amazon.${a.country === 'IN' ? 'in' : a.country === 'AE' ? 'ae' : a.country === 'SA' ? 'sa' : a.country === 'UK' ? 'co.uk' : 'com'}/dp/${encodeURIComponent(p.asin)}`} target="_blank" rel="noopener noreferrer" className="text-[#2B246D] hover:underline">{p.asin}</a></td>
                <td className={`${td} ${num}`}>{count(p.units)}</td><td className={`${td} ${num}`}>{m(p.revenue)}</td><td className={`${td} ${num}`}>{count(p.shippedUnits)}</td><td className={`${td} ${num}`}>{count(p.returnedUnits)}</td>
                <td className={`${td} ${num}`}>{count(p.views)}</td><td className={`${td} ${num}`}>{p.conversion == null ? '' : p.conversion.toFixed(1)}</td>
                <td className={`${td} ${num}`}>{p.stock == null ? '' : <>{count(p.stock)}{p.openPo ? <span className="block text-xs text-gray-500">{count(p.openPo)} on open POs</span> : null}</>}</td>
              </tr>))}</tbody>
          </table>
        </div>
        {v.products.length > 200 && <p className="mt-2 text-xs text-gray-500">The top 200 by revenue are shown. The download has all {count(v.products.length)}.</p>}
      </>}
    </>
  );
}
