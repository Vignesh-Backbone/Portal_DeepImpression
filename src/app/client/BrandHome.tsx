import Image from 'next/image';
import { ArrowUpRight, BarChart3, IndianRupee, Scale, TrendingUp } from 'lucide-react';
import type { BrandViewer } from '@/lib/clientPortal/brandViewer';
import { brandExtraPaths, brandPagePath } from '@/lib/nonClients';
import { SignOutButton } from './SignOutButton';

/** What a brand login of a dashboards-only brand (HAMMER) sees after signing in: its one dashboard, and sign out. */
export function BrandHome({ viewer }: { viewer: BrandViewer }) {
  const first = viewer.name.trim().split(/\s+/)[0] || viewer.label, extra = brandExtraPaths(brandPagePath(viewer.slug));
  return (
    <>
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image src="/branding/logo-primary.svg" alt="Backbone" width={120} height={28} className="h-7 w-auto" unoptimized />
            <span className="h-6 w-px bg-gray-200" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {viewer.logo ? <img src={viewer.logo} alt={viewer.label} className="h-8 w-auto max-w-[140px] rounded object-contain" /> : <span className="text-sm font-semibold text-gray-800">{viewer.label}</span>}
          </div>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-semibold text-[#2B246D]">Hello {first}</h1>
        <p className="mt-1 text-sm text-gray-600">Your {viewer.label} dashboard, prepared by Backbone.</p>
        <a href={brandPagePath(viewer.slug)} target="_blank" rel="noopener" className="mt-6 flex items-center gap-4 rounded-2xl border border-gray-200 bg-white p-5 hover:border-[#2B246D]">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-[#2B246D]"><BarChart3 className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-gray-900">{viewer.label} marketplace dashboard</span>
            <span className="block text-sm text-gray-600">Sales, stock and advertising by platform. Opens in a new tab; the first open can take up to a minute.</span>
          </span>
          <ArrowUpRight className="h-5 w-5 text-gray-400" />
        </a>
        {[
          { href: extra.pnl, Icon: TrendingUp, title: 'Profit and loss', text: 'Each platform\u2019s profit after COGS, platform charges, ads and your fixed expenses, with the profit and break-even ACoS of every product.' },
          { href: extra.prices, Icon: IndianRupee, title: 'Prices and costs', text: 'Fill the invoice price of products that have none yet, and your cost per unit. The dashboard values sales with them.' },
          { href: extra.reco, Icon: Scale, title: 'Account reconciliation', text: 'POs, invoices, GRNs and payments received from each platform, with deductions and what is still open.' },
        ].map(({ href, Icon, title, text }) => (
          <a key={href} href={href} target="_blank" rel="noopener" className="mt-3 flex items-center gap-4 rounded-2xl border border-gray-200 bg-white p-5 hover:border-[#2B246D]">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-[#2B246D]"><Icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-gray-900">{title}</span>
              <span className="block text-sm text-gray-600">{text}</span>
            </span>
            <ArrowUpRight className="h-5 w-5 text-gray-400" />
          </a>
        ))}
      </main>
    </>
  );
}
