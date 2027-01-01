import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ClientViewer } from '@/lib/clientPortal/access';
import { SignOutButton } from './SignOutButton';
import { dashboardsFor, inRegions } from '@/lib/clientPortal/dashboards';

export const Message = ({ title, text }: { title: string; text: string }) => (
  <main className="mx-auto max-w-lg px-4 py-24 text-center">
    <h1 className="text-xl font-semibold text-[#2B246D]">{title}</h1>
    <p className="mt-2 text-sm text-gray-600">{text}</p>
  </main>
);

/** The header every inner client page shares: both logos, the two pages, and sign out. */
export function Frame({ viewer, at, children }: { viewer: ClientViewer; at: 'data' | 'work' | 'warehouse' | 'cases' | 'daily' | 'meetings' | 'billing' | 'orders' | 'amazon' | 'prices'; children: React.ReactNode }) {
  const { client } = viewer, q = viewer.preview ? `?as=${encodeURIComponent(client.id)}` : '';
  // A client that is shown its reports only has no inner pages: every one of them leads back to its reports.
  if (client.reportsOnly) redirect(`/client${q}`);
  const logo = client.logoUrl && (client.logoUrl.startsWith('/') || client.logoUrl.startsWith('https://')) ? client.logoUrl : null;
  // "Sales and ads" opens the brand's full report straight away: its own dashboard, or its only report. A client with
  // reports for several countries and no dashboard of its own (Double Horse) gets the page that lists them.
  const reports = inRegions(dashboardsFor(client.names), viewer.regions);
  const report = reports.find((d) => d.key.startsWith('market-')) ?? (reports.length === 1 ? reports[0] : null);
  const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-medium ${on ? 'bg-[#2B246D] text-white' : 'text-gray-600 hover:bg-gray-100'}`;
  return (
    <>
      {viewer.preview && <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">Preview: this is what {client.name} sees after signing in. <Link href={`/clients/${client.id}?tab=value`} className="underline">Back to the client&apos;s profile</Link></div>}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href={`/client${q}`} className="flex items-center gap-3">
            <Image src="/branding/logo-primary.svg" alt="Backbone" width={120} height={28} className="h-7 w-auto" unoptimized />
            <span className="h-6 w-px bg-gray-200" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt={client.name} className="h-8 w-auto max-w-[120px] object-contain" /> : <span className="text-sm font-semibold text-gray-800">{client.name}</span>}
          </Link>
          <nav className="flex items-center gap-1" aria-label="Pages">
            {client.warehouse && <Link href={`/client/warehouse${q}`} className={tab(at === 'warehouse')}>Warehouse</Link>}
            {report
              ? <a href={`/api/client/dashboard/${report.key}${q}`} target="_blank" rel="noopener" className={tab(false)}>Sales and ads ↗</a>
              : <Link href={`/client/data${q}`} className={tab(at === 'data')}>Sales and ads</Link>}
            {client.amazon && <Link href={`/client/amazon${q}`} className={tab(at === 'amazon')}>Amazon</Link>}
            {!client.reportsOnly && !viewer.regions.length && <Link href={`/client/prices${q}`} className={tab(at === 'prices')}>Prices and profit</Link>}
            {client.retail && <Link href={`/client/billing${q}`} className={tab(at === 'billing')}>Billing</Link>}
            {client.orders && <Link href={`/client/orders${q}`} className={tab(at === 'orders')}>Orders</Link>}
            <Link href={`/client/daily${q}`} className={tab(at === 'daily')}>Daily work</Link>
            <Link href={`/client/meetings${q}`} className={tab(at === 'meetings')}>Meetings</Link>
            <Link href={`/client/cases${q}`} className={tab(at === 'cases')}>Cases</Link>
            <Link href={`/client/work${q}`} className={tab(at === 'work')}>Your wins</Link>
            {!viewer.preview && <span className="ml-2"><SignOutButton /></span>}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </>
  );
}
