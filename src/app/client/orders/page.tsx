import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import { clientViewer } from '@/lib/clientPortal/access';
import { istToday } from '@/lib/retail/server';
import { PLATFORMS, PLATFORM_KEYS, clientRow, clientTotals, type ClientPoRow } from '@/lib/flipkartPo/rules';
import { factsOf } from '@/lib/flipkartPo/server';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

const day = (s: string | null | undefined) => (s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const rs = (n: number | null | undefined) => (n == null ? '' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const TONE: Record<ClientPoRow['tone'], string> = { wait: 'bg-violet-50 text-violet-800', due: 'bg-amber-50 text-amber-800', late: 'bg-red-50 text-red-700', done: 'bg-emerald-50 text-emerald-700', off: 'bg-gray-100 text-gray-600' };
const th = 'px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-gray-500', td = 'px-3 py-3 align-top text-sm text-gray-800';

/**
 * The brand's Flipkart Minutes and Blinkit purchase orders from the PO to the payment: PO value, delivery, GRN value,
 * due date and each payment received (Vineeth, 23 Dec 2026). The same records as Desk's PO tracker, without Backbone's notes,
 * files or history, and without POs read from a mail that nobody has checked yet.
 */
export default async function ClientOrdersPage(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const today = istToday();
  const pos = await prisma.flipkartPo.findMany({ where: { clientId: viewer.client.id }, orderBy: { poDate: 'desc' }, take: 500 });
  const rows = pos.map((p) => clientRow(factsOf(p), today)).filter((r): r is ClientPoRow => !!r);
  const t = clientTotals(rows);
  const from = PLATFORM_KEYS.filter((k) => rows.some((r) => r.platform === k)).map((k) => PLATFORMS[k].name), many = from.length !== 1;
  const tiles: [string, string, string, boolean?][] = [
    ['PO value', rs(t.poValue), `${t.pos} purchase order${t.pos === 1 ? '' : 's'}`], ['GRN value', rs(t.grnValue), `received by ${many ? 'the marketplace' : from[0]}`],
    ['Payment received', rs(t.received), 'so far'], ['Pending', rs(t.pending), 'on received goods'], ['Overdue', rs(t.overdue), 'past the due date', t.overdue > 0],
  ];

  return (
    <Frame viewer={viewer} at="orders">
      <h1 className="text-2xl font-semibold text-[#2B246D]">Orders and payments</h1>
      <p className="mt-1 text-sm text-gray-600">Your {from.length ? from.join(' and ') : 'marketplace'} purchase orders, from the PO to the payment. {many ? 'Each marketplace' : from[0]} pays a set number of days after it records the goods as received (GRN); the due date is shown for each order.</p>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([l, v, sub, bad]) => <div key={l} className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-[11px] uppercase tracking-wider text-gray-500">{l}</p><p className={`mt-1 text-xl font-semibold tabular-nums ${bad ? 'text-red-600' : 'text-gray-900'}`}>{v}</p><p className="text-xs text-gray-500">{sub}</p></div>)}
      </div>
      {!rows.length ? <p className="mt-6 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Your purchase orders will show here once the first one is in.</p> : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[860px]">
            <thead><tr>{['Purchase order', 'PO value', 'Delivery', 'GRN', 'GRN value', 'Payment due', 'Payment received', 'Pending', 'Status'].map((h) => <th key={h} className={`${th} ${/value|Pending/.test(h) ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.poNo} className="border-t border-gray-100">
                  <td className={td}><span className="font-medium text-gray-900">{r.poNo}</span><span className="block text-xs text-gray-500">{PLATFORMS[r.platform].name} · {day(r.poDate)}</span></td>
                  <td className={`${td} text-right tabular-nums`}>{rs(r.poValue)}</td>
                  <td className={td}>{day(r.deliveryDate) || <span className="text-gray-400">Awaited</span>}</td>
                  <td className={td}>{day(r.grnDate) || <span className="text-gray-400">Awaited</span>}{r.grnNo && <span className="block text-xs text-gray-500">{r.grnNo}</span>}</td>
                  <td className={`${td} text-right tabular-nums`}>{rs(r.grnValue)}</td>
                  <td className={td}>{day(r.dueOn)}{r.late > 0 && <span className="block text-xs text-red-600">{r.late} day{r.late === 1 ? '' : 's'} late</span>}</td>
                  <td className={td}>
                    {r.payments.map((p, i) => <span key={i} className="block whitespace-nowrap tabular-nums">{rs(p.amount)} <span className="text-gray-500">on {day(p.date)}</span>{p.utr && <span className="block text-xs text-gray-500">UTR {p.utr}</span>}</span>)}
                    {!r.payments.length && r.grnDate && <span className="text-gray-400">None yet</span>}
                    {r.deducted > 1 && <span className="block text-xs text-amber-700">{rs(r.deducted)} deducted by {PLATFORMS[r.platform].short}</span>}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{r.grnDate ? rs(r.pending) : ''}</td>
                  <td className={td}><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE[r.tone]}`}>{r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Frame>
  );
}
