import Link from 'next/link';
import { redirect } from 'next/navigation';
import { clientViewer } from '@/lib/clientPortal/access';
import { accountsOf, profitView, sellerView, vendorView } from '@/lib/amazon/sp/view/data';
import { shortDay, type Range } from '@/lib/amazon/sp/view/shape';
import { Empty, Seller, Vendor, type Tab } from './Views';
import { Frame, Message } from '../Frame';

export const dynamic = 'force-dynamic';

/**
 * The brand's own Amazon numbers, read by Desk from Amazon every day: sales, orders, returns, products and profit, to look at and
 * to download. The only thing that can be typed in is the client's own cost per unit. Nothing on this page changes anything on Amazon (Vineeth, 27 Dec 2026: the client side is view and download only).
 */
export default async function ClientAmazonPage(props: { searchParams: Promise<{ as?: string; account?: string; range?: string; tab?: string }> }) {
  const sp = await props.searchParams;
  const { viewer, error } = await clientViewer(sp.as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. A client's account lead or an admin can preview it from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const accounts = await accountsOf(viewer.client.id, viewer.regions);
  if (!accounts.length) return <Frame viewer={viewer} at="amazon"><h1 className="text-2xl font-semibold text-[#2B246D]">Amazon</h1><Empty>Your Amazon account is not connected to Backbone yet. Your account manager can send you the link to connect it.</Empty></Frame>;
  const a = accounts.find((x) => x.id === sp.account) ?? accounts[0];
  const tab: Tab = sp.tab === 'orders' || sp.tab === 'returns' || sp.tab === 'profit' ? sp.tab : 'products';
  const [v, profit] = await Promise.all([a.kind === 'vendor' ? vendorView(a, sp.range) : sellerView(a, sp.range), a.kind === 'seller' && tab === 'profit' ? profitView(a, sp.range) : null]);
  const range: Range = v.range;
  const query = (o: Record<string, string | undefined>) => { const q = new URLSearchParams(); for (const [k, val] of Object.entries(o)) if (val) q.set(k, val); return q.toString(); };
  const as = viewer.preview ? viewer.client.id : undefined;
  const link = (o: { account?: string; range?: string; tab?: Tab }) => `/client/amazon?${query({ as, account: o.account ?? a.id, range: o.range ?? range.key, tab: o.account ? undefined : o.tab ?? tab })}`;
  const file = (kind: string) => `/api/client/amazon/export?${query({ as, account: a.id, range: range.key, kind })}`;
  const pill = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-medium ${on ? 'bg-[#2B246D] text-white' : 'border border-gray-300 bg-white text-gray-700 hover:border-[#2B246D]/50'}`;

  return (
    <Frame viewer={viewer} at="amazon">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[#2B246D]">Amazon</h1>
          <p className="mt-1 text-sm text-gray-600">{a.label}. {shortDay(range.from)} to {shortDay(range.to)}{a.syncedAt ? `, last updated ${a.syncedAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST` : ''}.</p>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Days shown">{(['7', '30', '90'] as const).map((k) => <Link key={k} href={link({ range: k })} className={pill(range.key === k)}>{k} days</Link>)}</div>
      </div>
      {accounts.length > 1 && <div className="mt-4 flex flex-wrap items-center gap-1" role="group" aria-label="Amazon account">{accounts.map((x) => <Link key={x.id} href={link({ account: x.id })} className={pill(x.id === a.id)}>{x.label}</Link>)}</div>}
      {v.kind === 'vendor' ? <Vendor v={v} a={a} file={file} /> : <Seller v={v} a={a} tab={tab} link={link} file={file} profit={profit} as={as ?? null} />}
      <p className="mt-8 text-xs text-gray-500">These numbers come straight from your Amazon account and are refreshed every day. Amazon keeps correcting the last few days, so they can change a little.</p>
    </Frame>
  );
}
