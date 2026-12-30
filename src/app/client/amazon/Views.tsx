import Link from 'next/link';
import { Download } from 'lucide-react';
import type { AdsView, AmazonAccount, PnlView, ProfitView, ReimburseView, SellerView, StockView, VendorView } from '@/lib/amazon/sp/view/data';
import { BUCKETS, CHARGES, INCOME } from '@/lib/amazon/sp/view/profit';
import { monthLabel, sheetOf, type SheetRow } from '@/lib/amazon/sp/view/pnl';
import { HIGH_DAYS, LOW_DAYS, STOCK_STATES, type StockState } from '@/lib/amazon/sp/view/stock';
import { Costs } from './Costs';
import { Expenses } from './Expenses';
import { count, money, pct, shortDay } from '@/lib/amazon/sp/view/shape';

// What the client's Amazon page draws for a seller account and for a vendor account. No data loading here.

const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-gray-500', td = 'px-3 py-2.5 align-top text-sm text-gray-800', num = 'text-right tabular-nums';
export const card = 'rounded-xl border border-gray-200 bg-white';
export const TABS = { products: 'Products', orders: 'Orders', returns: 'Returns', stock: 'Stock', profit: 'Profit', pnl: 'P&L', reimbursements: 'Reimbursements', ads: 'Ads' } as const;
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

export function Seller({ v, a, tab, link, file, profit, pnl, as = null, ads, daily = '/client/daily', stock, back }: { v: SellerView; a: AmazonAccount; tab: Tab; link: (o: { tab?: Tab }) => string; file: (kind: string) => string; profit?: ProfitView | null; pnl?: PnlView | null; as?: string | null; ads?: AdsView | null; daily?: string; stock?: StockView | null; back?: ReimburseView | null }) {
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

      <nav className="mt-6 flex items-center gap-1 overflow-x-auto border-b border-gray-200" aria-label="Tables">
        {(Object.keys(TABS) as Tab[]).map((t) => <Link key={t} href={link({ tab: t })} scroll={false} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${t === tab ? 'border-[#2B246D] text-[#2B246D]' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{TABS[t]}</Link>)}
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
      {tab === 'stock' && stock && <Stock s={stock} a={a} file={file} />}
      {tab === 'reimbursements' && back && <Reimbursements r={back} a={a} file={file} />}
      {tab === 'profit' && profit && <Profit p={profit} a={a} file={file} as={as} />}
      {tab === 'pnl' && pnl && <PnlSheet p={pnl} a={a} file={file} profitTab={link({ tab: 'profit' })} as={as} />}
      {tab === 'ads' && ads && <Ads v={ads} a={a} file={file} daily={daily} allSales={v.now.revenue} />}
    </>
  );
}

const STATE_STYLE: Record<StockState, string> = { out: 'bg-red-50 text-red-700', low: 'bg-amber-50 text-amber-800', ok: 'bg-emerald-50 text-emerald-700', high: 'bg-sky-50 text-sky-800', idle: 'bg-gray-100 text-gray-600' };
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const monthsText = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).map(monthName).join(', ')} and ${monthName(list[list.length - 1])}` : list.map(monthName).join(''));

/** Stock on the newest count against how fast it sold in these days. To look at and download; sending stock is done outside this page. */
export function Stock({ s, a, file }: { s: StockView; a: AmazonAccount; file: (kind: string) => string }) {
  const m = (n: number | null) => money(n, a.currency);
  if (!s.lines.length) return <Empty>Stock shows here once Amazon has sent the first stock count and the first days of sales.</Empty>;
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <Tile label="Ready to sell at Amazon" value={count(s.sellable)} sub={s.value == null ? (s.reserved ? `${count(s.reserved)} more reserved` : 'units') : `${m(s.value)} at your cost${s.unitsWithCost < s.sellable ? ', for the units with a cost' : ''}`} />
        <Tile label="On the way to Amazon" value={count(s.inbound)} sub="units sent, not yet on sale" />
        <Tile label="Out of stock" value={count(s.out)} sub={s.out ? 'products that sold in these days' : 'no selling product is out'} />
        <Tile label="Running low" value={count(s.low)} sub={`under ${LOW_DAYS} days of stock`} />
        <Tile label="Cannot be sold" value={count(s.unsellable)} sub="damaged or returned units at Amazon" />
      </div>
      <p className="mt-3 text-xs text-gray-500">{s.stockDay ? `Stock as Amazon counted it on ${shortDay(s.stockDay)}. ` : 'Amazon has not sent a stock count yet. '}Days of stock left = units ready to sell ÷ units sold a day over the {count(s.salesDays)} days with sales numbers; units on the way are not counted in it.{s.own ? ` Products you ship yourself are judged on the ${count(s.own)} units listed on Amazon.` : ''}</p>
      {s.days.length > 1 && <Bars label="Units ready to sell at Amazon, by day" points={s.days.map((d) => ({ date: d.date, value: d.units }))} format={(n) => count(n)} />}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-600">{count(s.lines.length)} product{s.lines.length === 1 ? '' : 's'}, the ones that need stock first.</p><Get href={file('stock')}>Stock</Get></div>
      <div className={`${card} mt-3 overflow-x-auto`}>
        <table className="w-full min-w-[900px]">
          <thead><tr>{['Product', 'Ready to sell', 'On the way', 'Reserved', 'Cannot be sold', 'Sold a day', 'Days left', 'Status'].map((h, i) => <th key={h} className={`${th} ${i && i < 7 ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{s.lines.slice(0, 300).map((l) => (
            <tr key={l.key} className="border-t border-gray-100">
              <td className={td}><Product name={l.name} asin={l.asin} sku={l.skus.join(' / ')} />{l.place === 'Self-shipped' && <span className="block text-xs text-gray-500">You ship this yourself</span>}</td>
              <td className={`${td} ${num}`}>{count(l.sellable)}</td><td className={`${td} ${num}`}>{l.inbound ? count(l.inbound) : ''}</td><td className={`${td} ${num}`}>{l.reserved ? count(l.reserved) : ''}</td><td className={`${td} ${num}`}>{l.unsellable ? count(l.unsellable) : ''}</td>
              <td className={`${td} ${num}`}>{!l.sold ? '' : l.perDay < 0.1 ? 'Under 0.1' : l.perDay.toFixed(l.perDay < 10 ? 1 : 0)}</td><td className={`${td} ${num}`}>{l.daysLeft == null ? '' : l.daysLeft > 365 ? 'Over a year' : count(l.daysLeft)}</td>
              <td className={td}><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATE_STYLE[l.state]}`}>{l.state === 'high' ? `Over ${HIGH_DAYS} days of stock` : STOCK_STATES[l.state]}</span></td>
            </tr>))}</tbody>
        </table>
      </div>
      {s.lines.length > 300 && <p className="mt-2 text-xs text-gray-500">The first 300 are shown. The download has all {count(s.lines.length)}.</p>}
    </>
  );
}

/** Money Amazon paid back for stock it lost or damaged, and the units still open. To look at and download; cases are raised by the Backbone team. */
export function Reimbursements({ r, a, file }: { r: ReimburseView; a: AmazonAccount; file: (kind: string) => string }) {
  const m = (n: number | null) => money(n, a.currency);
  if (!r.paidBy.length && !r.cases.length && !r.missing.length) return <Empty>{r.listed ? 'Amazon paid nothing back in these days, and its warehouses report no lost or damaged units.' : 'Reimbursements show here once Amazon has sent its first reimbursements list. That usually takes a few hours.'}</Empty>;
  return (
    <>
      <div className={`mt-4 grid grid-cols-2 gap-3 ${r.listed ? 'md:grid-cols-3 lg:grid-cols-5' : 'md:grid-cols-4'}`}>
        <Tile label="Paid back in your payouts" value={m(r.paid) || m(0)} sub="in the statements of these days" />
        <Tile label="Approved by Amazon" value={r.listed ? m(r.approved) || m(0) : 'Not read yet'} sub={r.listed ? `${count(r.cases.length)} reimbursement${r.cases.length === 1 ? '' : 's'}${r.unitsStock ? `, ${count(r.unitsStock)} units given back as stock` : ''}` : undefined} />
        {r.listed && <Tile label="Won back by Backbone" value={m(r.won.amount) || m(0)} sub={r.won.count ? `${count(r.won.count)} reimbursement${r.won.count === 1 ? '' : 's'}, ${count(r.won.units)} units, on claims raised with Amazon` : 'no approved claim in these days'} />}
        <Tile label="Lost or damaged at Amazon" value={r.ledgerMonths.length ? count(r.gone) : 'Not read yet'} sub={r.ledgerMonths.length ? `units, product by product: ${count(r.lost)} lost, ${count(r.found)} found again, ${count(r.damaged)} damaged` : undefined} />
        <Tile label="Not yet found or paid for" value={r.ledgerMonths.length ? count(r.open) : 'Not read yet'} sub={r.ledgerMonths.length ? `${count(r.settled)} of the ${count(r.gone)} paid for or replaced` : undefined} />
      </div>
      <p className="mt-3 text-xs text-gray-500">An approved reimbursement reaches the bank in a later payout, so the first two figures differ.{r.listed ? ' "Won back by Backbone" counts the reimbursements Amazon approved on a claim raised with it (they carry Amazon\'s case number), not the ones Amazon pays by itself.' : ''}{r.ledgerMonths.length ? ` Lost and damaged units are counted by whole month, here for ${monthsText(r.ledgerMonths)}. Amazon usually finds or pays for them by itself within about 45 days; older ones need a case with Amazon.` : ''}</p>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <h2 className="text-sm font-semibold text-gray-900">Paid back, by reason</h2>
          {!r.paidBy.length ? <Empty>No reimbursement in the payout statements of these days.</Empty> : <div className={`${card} mt-3 overflow-hidden`}><table className="w-full"><tbody>
            {r.paidBy.map((p) => <tr key={p.name} className="border-t border-gray-100 first:border-t-0"><td className={td}>{p.name}</td><td className={`${td} ${num} whitespace-nowrap ${p.amount < 0 ? 'text-red-700' : ''}`}>{m(p.amount)}</td></tr>)}
            <tr className="border-t border-gray-100 bg-gray-50 font-semibold"><td className={td}>Total</td><td className={`${td} ${num}`}>{m(r.paid) || m(0)}</td></tr>
          </tbody></table></div>}
        </div>
        <div className="lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Lost or damaged in Amazon&apos;s warehouses</h2>{r.missing.length > 0 && <Get href={file('lost-stock')}>Lost and damaged</Get>}</div>
          {!r.missing.length ? <Empty>{r.ledgerMonths.length ? 'No unit was lost or damaged in these months.' : 'Amazon has not sent its stock ledger for these months yet.'}</Empty> : <div className={`${card} mt-3 overflow-x-auto`}><table className="w-full min-w-[560px]">
            <thead><tr>{['Product', 'Lost', 'Found again', 'Damaged', 'Paid for or replaced', 'Still open'].map((h, i) => <th key={h} className={`${th} ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>{r.missing.slice(0, 50).map((x) => <tr key={x.sku} className="border-t border-gray-100"><td className={td}><Product name={r.names[x.sku] ?? null} asin={x.asin} sku={x.sku} /></td><td className={`${td} ${num}`}>{count(x.lost)}</td><td className={`${td} ${num}`}>{count(x.found)}</td><td className={`${td} ${num}`}>{count(x.damaged)}</td><td className={`${td} ${num}`}>{count(x.settled)}</td><td className={`${td} ${num} ${x.open ? 'font-semibold text-amber-800' : ''}`}>{count(x.open)}</td></tr>)}</tbody>
          </table></div>}
        </div>
      </div>
      {r.cases.length > 0 && <>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Reimbursements Amazon approved</h2><Get href={file('reimbursements')}>All reimbursements</Get></div>
        <div className={`${card} mt-3 overflow-x-auto`}><table className="w-full min-w-[760px]">
          <thead><tr>{['Approved on', 'Product', 'Reason', 'Units', 'Amount'].map((h) => <th key={h} className={`${th} ${/Units|Amount/.test(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{r.cases.slice(0, 100).map((c, i) => <tr key={`${c.reimbursementId}-${c.sku}-${i}`} className="border-t border-gray-100">
            <td className={`${td} whitespace-nowrap`}>{shortDay(c.date)}</td><td className={td}><Product name={c.sku ? r.names[c.sku] ?? null : null} asin={c.asin} sku={c.sku} /></td>
            <td className={td}>{c.reason}{c.caseId && <span className="block text-xs text-gray-500">Amazon case {c.caseId}</span>}{c.won && <><span className="mt-1 inline-block whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Won by Backbone</span>{(c.won.subject || c.won.by) && <span className="block text-xs text-gray-500">{[c.won.subject, c.won.by ? `raised by ${c.won.by}` : null].filter(Boolean).join(', ')}</span>}</>}</td>
            <td className={`${td} ${num}`}>{count(c.qty || c.qtyCash + c.qtyStock)}{c.qtyStock ? <span className="block text-xs text-gray-500">{count(c.qtyStock)} as stock</span> : null}</td><td className={`${td} ${num}`}>{m(c.amount) || m(0)}</td>
          </tr>)}</tbody>
        </table></div>
        {r.cases.length > 100 && <p className="mt-2 text-xs text-gray-500">The newest 100 are shown. The download has all {count(r.cases.length)}.</p>}
      </>}
    </>
  );
}

/** What is left of the period's sales after Amazon, and after the cost of the goods once those are entered. */
export function Profit({ p, a, file, as }: { p: ProfitView; a: AmazonAccount; file: (kind: string) => string; as: string | null }) {
  const m = (n: number | null) => money(n, a.currency);
  const missing = p.unitsSold - p.unitsWithCost;
  const line = (label: string, about: string, amount: number, strong = false) => (
    <tr key={label} className={`border-t border-gray-100 ${strong ? 'bg-gray-50 font-semibold' : ''}`}>
      <td className={td}><span className="text-gray-900">{label}</span>{about && <span className="block text-xs font-normal text-gray-500">{about}</span>}</td>
      <td className={`${td} ${num} ${amount < 0 ? 'text-red-700' : 'text-gray-900'}`}>{m(amount) || m(0)}</td>
    </tr>
  );
  if (!p.payouts.count) return <Empty>Profit shows here once Amazon&apos;s first payout statement has been read. That usually takes a few hours after the account is connected.</Empty>;
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Product sales" value={m(p.buckets.sales)} sub={`${count(p.unitsSold)} units paid out`} />
        <Tile label="Left after Amazon" value={m(p.net)} sub={p.buckets.sales > 0 ? `${pct((p.net / p.buckets.sales) * 100)} of product sales` : undefined} />
        <Tile label="Cost of goods" value={p.unitsWithCost ? m(p.costOfGoods) : 'Not entered'} sub={missing > 0 ? `${count(missing)} units have no cost yet` : 'every unit has a cost'} />
        <Tile label="Profit" value={p.profit == null ? 'Needs costs' : m(p.profit)} sub={p.profit == null ? 'add the missing costs below' : p.margin == null ? undefined : `${pct(p.margin)} of product sales`} />
      </div>
      <p className="mt-3 text-xs text-gray-500">From Amazon&apos;s payout statements, by the day Amazon posted each amount{p.payouts.newest ? `; the newest statement ends ${shortDay(p.payouts.newest)}` : ''}. Sales in the last days are not in a statement yet, so this runs behind the sales shown above.{p.firstDay && p.firstDay > p.range.from ? ` Statements here start on ${shortDay(p.firstDay)}.` : ''}</p>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Where the money went</h2><Get href={file('profit')}>Summary</Get></div>
          <div className={`${card} mt-3 overflow-hidden`}>
            <table className="w-full"><tbody>
              {INCOME.filter((b) => b === 'sales' || p.buckets[b] !== 0).map((b) => line(BUCKETS[b].label, BUCKETS[b].about, p.buckets[b]))}
              {line('Income after refunds', '', p.income, true)}
              {CHARGES.filter((b) => p.buckets[b] !== 0).map((b) => line(BUCKETS[b].label, BUCKETS[b].about, p.buckets[b]))}
              {line('Left after Amazon', 'Before the cost of the goods', p.net, true)}
              {p.unitsWithCost > 0 && line('Cost of goods', missing > 0 ? `For ${count(p.unitsWithCost)} of ${count(p.unitsSold)} units; the rest have no cost yet` : 'Units paid out × your cost per unit', -p.costOfGoods)}
              {p.profit != null && line('Profit', '', p.profit, true)}
            </tbody></table>
          </div>
        </div>
        <div className="lg:col-span-2">
          <h2 className="text-sm font-semibold text-gray-900">Not part of profit</h2>
          <div className={`${card} mt-3 overflow-hidden`}>
            <table className="w-full"><tbody>
              {line(BUCKETS.tax.label, BUCKETS.tax.about, p.tax)}
              {p.balance !== 0 && line(BUCKETS.balance.label, BUCKETS.balance.about, p.balance)}
              {line('Total of these payout lines', 'Left after Amazon plus the lines above: what Amazon paid for these days', p.paidOut, true)}
              {p.gstOnFees !== 0 && line('GST on Amazon fees', 'Already inside the fees on the left; your accountant can claim it', p.gstOnFees)}
              {p.shared !== 0 && line('Charges not tied to a product', 'Ads, storage and courier charges: in the summary, not in the product rows below', p.shared)}
            </tbody></table>
          </div>
        </div>
      </div>
      {p.products.length > 0 && <>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Profit by product</h2><Get href={file('profit-products')}>Profit by product</Get></div>
        <Costs account={a.id} as={as} currency={a.currency} rows={p.products.slice(0, 300).map((r) => ({ sku: r.sku, name: p.names[r.sku]?.name ?? null, asin: p.names[r.sku]?.asin ?? null, units: r.units, sales: m(r.sales), net: m(r.net), cost: r.cost, profit: r.profit == null ? '' : m(r.profit), margin: pct(r.margin) }))} />
      </>}
    </>
  );
}

/** The monthly P&L sheet: one column a month, from payout statements, the ads account and the costs entered. View and download only. */
export function PnlSheet({ p, a, file, profitTab, as }: { p: PnlView; a: AmazonAccount; file: (kind: string) => string; profitTab: string; as: string | null }) {
  const m = (n: number | null) => (n == null ? '' : money(n, a.currency) || money(0, a.currency));
  if (!p.hasPayouts) return <Empty>The P&amp;L shows here once Amazon&apos;s first payout statement has been read. That usually takes a few hours after the account is connected.</Empty>;
  const rows = sheetOf(p), t = p.total, missing = t.pay.unitsSold - t.pay.unitsWithCost;
  const cell = (r: SheetRow, v: number | null) => (v == null ? '' : r.percent ? pct(v) : r.plain ? count(v) : m(v));
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Product sales" value={m(t.pay.buckets.sales)} sub={`${count(t.pay.unitsSold)} units paid out`} />
        <Tile label={p.adsLinked ? 'Left after Amazon and ads' : 'Left after Amazon'} value={m(t.afterAds)} sub={t.pay.buckets.sales > 0 ? `${pct((t.afterAds / t.pay.buckets.sales) * 100)} of product sales` : undefined} />
        <Tile label="Cost of goods" value={t.pay.unitsWithCost ? m(t.pay.costOfGoods) : 'Not entered'} sub={missing > 0 ? `${count(missing)} units have no cost yet` : 'every unit has a cost'} />
        <Tile label="Profit" value={t.profit == null ? 'Needs costs' : m(t.profit)} sub={t.profit == null ? 'add the missing costs on the Profit tab' : t.margin == null ? undefined : `${pct(t.margin)} of product sales`} />
      </div>
      <p className="mt-3 text-xs text-gray-500">
        The last {p.months.length} months, from Amazon&apos;s payout statements by the day Amazon posted each amount{p.payouts.newest ? `; the newest statement ends ${shortDay(p.payouts.newest)}` : ''}.
        {p.firstDay && p.firstDay > `${p.monthKeys[0]}-01` ? ` Statements here start on ${shortDay(p.firstDay)}, so earlier months are empty or part months.` : ''} The newest month is not complete until its last payout arrives.
        {p.adsLinked ? '' : ' No Amazon Ads account of this store is linked to Backbone yet, so only the advertising Amazon took from a payout is counted.'}
        {missing > 0 && <> Costs are entered on the <Link href={profitTab} className="font-medium text-[#2B246D] underline">Profit tab</Link>.</>}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Profit and loss by month</h2><Get href={file('pnl')}>P&amp;L sheet (Excel)</Get></div>
      <div className={`${card} mt-3 overflow-x-auto`}>
        <table className="w-full min-w-[720px]">
          <thead><tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wider text-gray-500"><th className={td}>&nbsp;</th>{p.monthKeys.map((k) => <th key={k} className={`${td} ${num}`}>{monthLabel(k)}</th>)}<th className={`${td} ${num}`}>Total</th></tr></thead>
          <tbody>
            {rows.map((r) => r.kind === 'head'
              ? <tr key={r.label} className="border-t border-gray-200"><td colSpan={p.monthKeys.length + 2} className={`${td} pt-4 text-[11px] font-semibold uppercase tracking-wider text-gray-500`}>{r.label}</td></tr>
              : <tr key={r.label} className={`border-t border-gray-100 ${r.kind === 'strong' ? 'bg-gray-50 font-semibold' : ''}`}>
                <td className={td}><span className={r.kind === 'note' ? 'text-gray-600' : 'text-gray-900'}>{r.label}</span>{r.about && <span className="block max-w-xs text-xs font-normal text-gray-500">{r.about}</span>}</td>
                {r.values.map((v, i) => <td key={p.monthKeys[i]} className={`${td} ${num} ${(v ?? 0) < 0 ? 'text-red-700' : r.kind === 'note' ? 'text-gray-600' : 'text-gray-900'}`}>{cell(r, v)}</td>)}
                <td className={`${td} ${num} ${(r.total ?? 0) < 0 ? 'text-red-700' : 'text-gray-900'}`}>{cell(r, r.total)}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <Expenses account={a.id} as={as} currency={a.currency} months={p.months.map((x) => ({ month: x.month, label: monthLabel(x.month), amount: -x.expenses, note: p.notes[x.month] ?? '' }))} />
    </>
  );
}

const TAGS: Record<string, string> = { Ads: 'bg-emerald-50 text-emerald-800', 'Account management': 'bg-indigo-50 text-[#2B246D]', Operations: 'bg-sky-50 text-sky-800', Creative: 'bg-fuchsia-50 text-fuchsia-800', Warehouse: 'bg-amber-50 text-amber-800' };
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The store's ads to look at and download, and what the Backbone team did in these days. Nothing here changes the ads. */
export function Ads({ v, a, file, daily, allSales }: { v: AdsView; a: AmazonAccount; file: (kind: string) => string; daily: string; allSales?: number }) {
  const m = (n: number | null) => money(n, a.currency);
  const things = v.feed.reduce((n, d) => n + d.items.length, 0), shown = v.feed.slice(0, 14);
  const tacos = allSales && allSales > 0 && v.now.cost > 0 ? (v.now.cost / allSales) * 100 : null;
  const cols = ['Ad spend', 'Ad sales', 'ACOS', 'Orders', 'Clicks', 'Cost per click'];
  const cells = (r: AdsView['now']) => <><td className={`${td} ${num}`}>{m(r.cost) || m(0)}</td><td className={`${td} ${num}`}>{m(r.sales) || m(0)}</td><td className={`${td} ${num}`}>{pct(r.acos)}</td><td className={`${td} ${num}`}>{count(r.orders)}</td><td className={`${td} ${num}`}>{count(r.clicks)}</td><td className={`${td} ${num}`}>{m(r.cpc)}</td></>;
  const head = (first: string) => <thead><tr>{[first, ...cols].map((h, i) => <th key={h} className={`${th} ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>;
  return (
    <>
      {!v.linked ? <Empty>Your Amazon Ads account for this store is not linked to Backbone yet, so there are no ads numbers to show here. Your account manager can link it.</Empty> : v.now.impressions === 0 && v.now.cost === 0 ? <Empty>No ads ran in these days{v.historyFrom && v.historyFrom > v.range.from ? `. Ads numbers here start on ${shortDay(v.historyFrom)}` : ''}.</Empty> : <>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <Tile label="Ad spend" value={m(v.now.cost)} sub={v.delta.cost == null ? undefined : `${v.delta.cost > 0 ? 'up' : 'down'} ${Math.abs(v.delta.cost).toFixed(1)}% vs the days before`} />
          <Tile label="Sales from ads" value={m(v.now.sales)} delta={v.delta.sales} />
          <Tile label="ACOS" value={pct(v.now.acos) || 'No sales'} delta={v.delta.acos} lowerIsBetter sub="ad spend as a share of ad sales" />
          <Tile label="Return on spend" value={v.now.roas == null ? '' : `${v.now.roas.toFixed(2)}×`} sub={v.now.roas == null ? undefined : `${m(1)} spent brings ${m(v.now.roas)} of sales`} />
          <Tile label="Orders from ads" value={count(v.now.orders)} delta={v.delta.orders} />
          <Tile label="Clicks" value={count(v.now.clicks)} sub={v.now.cpc == null ? undefined : `${m(v.now.cpc)} a click`} />
        </div>
        <p className="mt-3 text-xs text-gray-500">Sales from ads are the orders Amazon links to an ad click within 14 days.{tacos != null ? ` Ad spend was ${pct(tacos)} of all your sales on this store in these days.` : ''}{v.historyFrom && v.historyFrom > v.range.from ? ` Ads numbers here start on ${shortDay(v.historyFrom)}.` : ''}{v.weekly ? ' Days older than about two months are kept as weekly totals, shown on the Monday.' : ''}</p>
        <Bars points={v.days.map((d) => ({ date: d.date, value: d.cost }))} label="Ad spend by day" format={(n) => m(n) || m(0)} />
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">By kind of ad</h2><Get href={file('ads-daily')}>Ads by day</Get></div>
        <div className={`${card} mt-3 overflow-x-auto`}><table className="w-full min-w-[720px]">{head('Kind of ad')}<tbody>{v.types.map((t) => <tr key={t.type} className="border-t border-gray-100"><td className={td}>{t.label}</td>{cells(t)}</tr>)}</tbody></table></div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">Campaigns</h2><Get href={file('ads-campaigns')}>All campaigns</Get></div>
        <div className={`${card} mt-3 overflow-x-auto`}><table className="w-full min-w-[820px]">{head('Campaign')}<tbody>{v.campaigns.slice(0, 25).map((c, i) => <tr key={`${c.type}-${c.name}-${i}`} className="border-t border-gray-100"><td className={td}><span className="line-clamp-2 max-w-md text-gray-900">{c.name}</span><span className="block text-xs text-gray-500">{c.type === 'SP' ? 'Sponsored Products' : c.type === 'SB' ? 'Sponsored Brands' : c.type === 'SD' ? 'Sponsored Display' : c.type}</span></td>{cells(c)}</tr>)}</tbody></table></div>
        {v.campaigns.length > 25 && <p className="mt-2 text-xs text-gray-500">The 25 campaigns that spent the most, of {count(v.campaigns.length)}. The download has all of them.</p>}
        {v.terms.length > 0 && <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">What shoppers searched before buying</h2><Get href={file('ads-terms')}>Search terms</Get></div>
          <div className={`${card} mt-3 overflow-x-auto`}><table className="w-full min-w-[720px]">{head('Search term')}<tbody>{v.terms.slice(0, 15).map((t) => <tr key={t.term} className="border-t border-gray-100"><td className={td}>{t.term}</td>{cells(t)}</tr>)}</tbody></table></div>
        </>}
      </>}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-gray-900">What your Backbone team did</h2>{things > 0 && <Get href={file('team-work')}>Team work</Get>}</div>
      {!things ? <Empty>Your team&apos;s work will appear here as it is logged: changes to your ads, listings fixed, cases raised and the rest.</Empty> : <>
        <p className="mt-1 text-xs text-gray-500">{count(things)} {things === 1 ? 'thing' : 'things'} done from {shortDay(v.range.from)} to today. Changes to your ads are made by your Backbone team; nothing on this page changes them.</p>
        <div className="mt-3 flex flex-col gap-3">{shown.map((d) => (
          <section key={d.day} className={`${card} p-4`}>
            <h3 className="text-sm font-semibold text-[#2B246D]">{longDay(d.day)}</h3>
            <ul className="mt-1 divide-y divide-gray-100">{d.items.map((i, k) => <li key={k} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2"><span className={`mt-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${TAGS[i.tag] ?? 'bg-gray-100 text-gray-700'}`}>{i.tag}</span><div className="min-w-[220px] flex-1"><p className="text-sm text-gray-900">{i.title}</p>{i.who && <p className="text-xs text-gray-500">{i.who}</p>}</div></li>)}</ul>
          </section>))}</div>
        <p className="mt-3 text-xs text-gray-500">{v.feed.length > shown.length ? `The newest ${shown.length} days are shown. ` : ''}<Link href={daily} className="font-medium text-[#2B246D] underline">Daily work</Link> has everything your team did, with the cases raised with Amazon.</p>
      </>}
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
