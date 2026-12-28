import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { istToday } from '@/lib/retail/server';
import Link from 'next/link';
import { PLATFORMS, PLATFORM_KEYS, clientRow, clientTotals, onPlatform, type ClientInvRow, type ClientPoRow, type Platform } from '@/lib/flipkartPo/rules';
import { factsOf } from '@/lib/flipkartPo/server';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

const day = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const rs = (n: number | null | undefined) => (n == null ? '' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const TONE: Record<ClientInvRow['tone'], string> = { wait: 'bg-violet-50 text-violet-800', due: 'bg-amber-50 text-amber-800', late: 'bg-red-50 text-red-700', done: 'bg-emerald-50 text-emerald-700', off: 'bg-gray-100 text-gray-600' };
const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-gray-500', td = 'px-3 py-3 align-top text-sm text-gray-800';

/**
 * The brand's Blinkit, Flipkart Minutes and First Club purchase orders (one chosen, or all: Vineeth, 28 Dec 2026) from the PO to the payment: PO value, delivery, each invoice
 * against the PO with its GRN value, due date and each payment received (Vineeth, 23 and 24 Dec 2026). The same records as Desk's PO tracker, without Backbone's notes,
 * files or history, and without POs read from a mail that nobody has checked yet.
 */
export default async function ClientOrdersPage(props: { searchParams: Promise<{ as?: string; platform?: string }> }) {
  const { as, platform } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const today = istToday();
  const pos = await prisma.flipkartPo.findMany({ where: { clientId: viewer.client.id }, orderBy: { poDate: 'desc' }, take: 500 });
  const all = pos.map((p) => clientRow(factsOf(p), today)).filter((r): r is ClientPoRow => !!r);
  const chosen = (PLATFORM_KEYS as string[]).includes(platform ?? '') ? (platform as Platform) : null;
  const rows = onPlatform(all, chosen), t = clientTotals(rows);
  const href = (k: Platform | null) => { const q = new URLSearchParams(); if (as) q.set('as', as); if (k) q.set('platform', k); const s = q.toString(); return `/client/orders${s ? `?${s}` : ''}`; };
  const picks: [Platform | null, string, number][] = [[null, 'All platforms', all.length], ...PLATFORM_KEYS.map((k): [Platform, string, number] => [k, PLATFORMS[k].name, all.filter((r) => r.platform === k).length])];
  const from = PLATFORM_KEYS.filter((k) => rows.some((r) => r.platform === k)).map((k) => PLATFORMS[k].name), many = from.length !== 1;
  const tiles: [string, string, string, boolean?][] = [
    ['PO value', rs(t.poValue), `${t.pos} purchase order${t.pos === 1 ? '' : 's'}`], ['Invoiced', rs(t.invoiced), 'against the POs'], ['GRN value', rs(t.grnValue), `received by ${many ? 'the marketplace' : from[0]}`],
    ['Payment received', rs(t.received), 'so far'], ['Pending', rs(t.pending), 'on received goods'], ['Overdue', rs(t.overdue), 'past the due date', t.overdue > 0],
  ];

  return (
    <Frame viewer={viewer} at="orders">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Orders and payments</h1>
      <p className="mt-1 text-sm text-gray-600">Your {from.length ? from.join(' and ') : 'marketplace'} purchase orders, from the PO to the payment. Each supply against a PO has its invoice. {many ? 'Each marketplace' : from[0]} pays a set number of days after it records the invoiced goods as received (GRN); the due date is shown for each invoice.</p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Platform">
        {picks.map(([k, name, n]) => <Link key={name} href={href(k)} aria-current={k === chosen ? 'true' : undefined} className={`rounded-full border px-4 py-1.5 text-sm font-medium ${k === chosen ? 'border-[#2B246D] bg-[#2B246D] text-white' : 'border-gray-200 bg-white text-[#2B246D] hover:border-[#2B246D]'}`}>{name}<span className="ml-1.5 font-normal opacity-70">{n}</span></Link>)}
      </div>
      {/* three across, so a figure in crores with its paise still fits on one line */}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        {tiles.map(([l, v, sub, bad]) => <div key={l} className="min-w-0 rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className={`mt-1 whitespace-nowrap text-base font-semibold tabular-nums sm:text-2xl ${bad ? 'text-red-600' : 'text-gray-900'}`}>{v}</p><p className="text-xs text-gray-500">{sub}</p></div>)}
      </div>
      {!rows.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">{chosen && all.length ? `No ${PLATFORMS[chosen].name} purchase order yet.` : 'Your purchase orders will show here once the first one is in.'}</p> : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[1120px]">
            <thead><tr>{['Purchase order', 'PO value', 'Delivery', 'Invoice', 'Invoice value', 'GRN', 'GRN value', 'Payment due', 'Payment received', 'Pending', 'Status'].map((h) => <th key={h} className={`${th} ${/value|Pending/.test(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.flatMap((r) => (r.invoices.length ? r.invoices : [null]).map((i, n) => (
                <tr key={`${r.poNo}-${n}`} className="border-t border-gray-100">
                  {n === 0 && <>
                    <td rowSpan={r.invoices.length || 1} className={td}><span className="font-medium text-gray-900">{r.poNo}</span><span className="block text-xs text-gray-500">{PLATFORMS[r.platform].name} · {day(r.poDate)}</span></td>
                    <td rowSpan={r.invoices.length || 1} className={`${td} text-right tabular-nums`}>{rs(r.poValue)}</td>
                    <td rowSpan={r.invoices.length || 1} className={td}>{day(r.deliveryDate) || <span className="text-gray-400">Awaited</span>}</td>
                  </>}
                  {!i ? <><td colSpan={7} className={`${td} text-gray-400`}>No invoice yet</td><td className={td}><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE[r.tone]}`}>{r.status}</span></td></> : <>
                    <td className={td}><span className="text-gray-900">{i.no}</span><span className="block text-xs text-gray-500">{day(i.date)}</span></td>
                    <td className={`${td} text-right tabular-nums`}>{rs(i.value)}</td>
                    <td className={td}>{day(i.grnDate) || <span className="text-gray-400">Awaited</span>}{i.grnNo && <span className="block text-xs text-gray-500">{i.grnNo}</span>}</td>
                    <td className={`${td} text-right tabular-nums`}>{rs(i.grnValue)}</td>
                    <td className={td}>{day(i.dueOn)}{i.late > 0 && <span className="block text-xs text-red-600">{i.late} day{i.late === 1 ? '' : 's'} late</span>}</td>
                    <td className={td}>
                      {i.payments.map((p, k) => <span key={k} className="block whitespace-nowrap tabular-nums">{rs(p.amount)} <span className="text-gray-500">on {day(p.date)}</span>{p.utr && <span className="block text-xs text-gray-500">UTR {p.utr}</span>}</span>)}
                      {!i.payments.length && i.grnDate && <span className="text-gray-400">None yet</span>}
                      {i.deducted > 1 && <span className="block text-xs text-amber-700">{rs(i.deducted)} deducted by {PLATFORMS[r.platform].short}</span>}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{i.grnDate ? rs(i.pending) : ''}</td>
                    <td className={td}><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE[i.tone]}`}>{i.status}</span></td>
                  </>}
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </Frame>
  );
}
