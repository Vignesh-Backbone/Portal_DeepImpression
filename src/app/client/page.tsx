import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowUpRight, BarChart3 } from 'lucide-react';
import { clientViewer, dashboardsFor } from '@/lib/clientPortal/access';
import { DASHBOARDS } from '@/lib/commandCentreDrive';
import { SignOutButton } from './SignOutButton';

export const dynamic = 'force-dynamic';

const Message = ({ title, text }: { title: string; text: string }) => (
  <main className="mx-auto max-w-lg px-4 py-24 text-center">
    <h1 className="text-xl font-semibold text-[#2B246D]">{title}</h1>
    <p className="mt-2 text-sm text-gray-600">{text}</p>
  </main>
);

/** A client's home: their brand, and the dashboards Backbone keeps for them. */
export default async function ClientHome(props: { searchParams: Promise<{ as?: string }> }) {
  const { as } = await props.searchParams;
  const { viewer, error } = await clientViewer(as);
  if (error === 'signed-out') redirect('/login');
  if (error === 'forbidden') return <Message title="This page is for clients" text="Staff use the main portal. An admin can preview a client's page from that client's profile." />;
  if (!viewer) return <Message title="Nothing to show yet" text="This login is not linked to an active client. Please contact your Backbone account manager." />;

  const { client } = viewer;
  const dashboards = dashboardsFor(client.names);
  const q = viewer.preview ? `?as=${encodeURIComponent(client.id)}` : '';
  const logo = client.logoUrl && (client.logoUrl.startsWith('/') || client.logoUrl.startsWith('https://')) ? client.logoUrl : null;

  return (
    <>
      {viewer.preview && (
        <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          Preview: this is what {client.name} sees after signing in. <Link href={`/clients/${client.id}`} className="underline">Back to the client&apos;s profile</Link>
        </div>
      )}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/branding/logo-primary.svg" alt="Backbone" width={120} height={28} className="h-7 w-auto" unoptimized />
            <span className="h-6 w-px bg-gray-200" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt={client.name} className="h-8 w-auto max-w-[120px] object-contain" /> : <span className="text-sm font-semibold text-gray-800">{client.name}</span>}
          </div>
          <div className="flex items-center gap-3">
            {!viewer.preview && <span className="hidden text-sm text-gray-500 sm:inline">{viewer.name}</span>}
            {!viewer.preview && <SignOutButton />}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold text-[#2B246D]">{client.name}</h1>
        <p className="mt-1 text-sm text-gray-600">Your dashboards, prepared by Backbone.</p>

        <h2 className="mt-8 text-xs font-medium uppercase tracking-wider text-gray-400">Dashboards</h2>
        {dashboards.length === 0 ? (
          <p className="mt-3 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Your dashboard is being set up. Your Backbone account manager will let you know when it is ready.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {dashboards.map((d) => (
              <a key={d.key} href={`/api/client/dashboard/${d.key}${q}`} target="_blank" rel="noopener" className="group rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#2B246D]/10 text-[#2B246D]"><BarChart3 className="h-5 w-5" /></span>
                  <ArrowUpRight className="h-4 w-4 text-gray-400 group-hover:text-[#2B246D]" />
                </div>
                <p className="mt-4 text-base font-semibold text-gray-900">{d.label}</p>
                <p className="mt-1 text-sm text-gray-600">{DASHBOARDS[d.key]?.about ?? 'Opens in a new tab.'}</p>
              </a>
            ))}
          </div>
        )}

        <h2 className="mt-8 text-xs font-medium uppercase tracking-wider text-gray-400">Also for you</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link href={`/client/data${q}`} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow">
            <p className="text-base font-semibold text-gray-900">Sales and ads this month</p>
            <p className="mt-1 text-sm text-gray-600">Sales, units, ad spend and ad cost, by marketplace, against last month.</p>
          </Link>
          <Link href={`/client/work${q}`} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-[#2B246D]/40 hover:shadow">
            <p className="text-base font-semibold text-gray-900">What Backbone did for you</p>
            <p className="mt-1 text-sm text-gray-600">Every piece of work we finished, who did it, and what it was worth.</p>
          </Link>
        </div>

        <p className="mt-10 text-xs text-gray-400">Questions about these numbers? Reply to your Backbone account manager, or write to info@backboneindia.com.</p>
      </main>
    </>
  );
}
