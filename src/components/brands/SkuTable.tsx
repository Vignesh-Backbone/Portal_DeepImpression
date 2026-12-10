'use client';

/** Every product of a brand this month: sales, units, change on last month, ads and stock. Sortable and downloadable. */
import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { downloadCsv } from '@/lib/csv';
import type { KamHome } from '@/lib/kamHomeData';
import { btn, field, int, money, muted, td, th } from './ui';

type Brand = KamHome['brands'][number];
type Key = 'product' | 'platform' | 'revenue' | 'units' | 'change' | 'adSpend' | 'acos' | 'stock';

export const skuHead = ['Brand', 'Platform', 'SKU', 'Product', 'Sales', 'Units', 'Units same days last month', 'Change %', 'Ad spend', 'Ad sales', 'ACoS %', 'Stock'];
export const skuRows = (b: Brand) => b.skus.map((s) => [b.name, s.platform, s.sku, s.product, s.revenue, s.units, s.prevUnits, s.prevUnits ? ((s.units - s.prevUnits) / s.prevUnits) * 100 : null, s.adSpend, s.adSales, s.adSales ? (s.adSpend / s.adSales) * 100 : null, s.stock]);

export function SkuTable({ b, month }: { b: Brand; month: string }) {
  const [sort, setSort] = useState<{ k: Key; up: boolean }>({ k: 'revenue', up: false }), [q, setQ] = useState(''), [plat, setPlat] = useState('all');
  const platforms = useMemo(() => [...new Set(b.skus.map((s) => s.platform))].sort(), [b]);
  const rows = useMemo(() => {
    const val = (s: Brand['skus'][number]): number | string => sort.k === 'product' ? s.product : sort.k === 'platform' ? s.platform : sort.k === 'change' ? (s.prevUnits ? (s.units - s.prevUnits) / s.prevUnits : -Infinity) : sort.k === 'acos' ? (s.adSales ? s.adSpend / s.adSales : -Infinity) : sort.k === 'stock' ? (s.stock ?? -Infinity) : s[sort.k];
    return b.skus.filter((s) => (plat === 'all' || s.platform === plat) && (!q || `${s.sku} ${s.product}`.toLowerCase().includes(q.toLowerCase())))
      .sort((a, c) => { const x = val(a), y = val(c); const r = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number); return sort.up ? r : -r; });
  }, [b, sort, q, plat]);
  const head: [Key, string][] = [['product', 'Product'], ['platform', 'Platform'], ['revenue', 'Sales'], ['units', 'Units'], ['change', 'On last month'], ['adSpend', 'Ad spend'], ['acos', 'ACoS'], ['stock', 'Stock']];
  if (!b.skus.length) return <div className={cn(muted, 'text-sm')}>No product-level figures for this brand this month.</div>;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input className={cn(field, 'w-56')} placeholder="Search SKU or product" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
        <select className={field} value={plat} onChange={(e) => setPlat(e.target.value)} aria-label="Platform"><option value="all">All platforms</option>{platforms.map((p) => <option key={p}>{p}</option>)}</select>
        <span className={muted}>{rows.length} of {b.skus.length} products</span>
        <button className={cn(btn, 'ml-auto')} onClick={() => downloadCsv(`${b.slug}-sku-${month}`, skuHead, skuRows(b))}>Download SKU data</button>
      </div>
      <div className="max-h-[28rem] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-gray-50 dark:bg-[#131317]"><tr>{head.map(([k, l]) => <th key={k} className={th}><button className="uppercase" onClick={() => setSort((s) => ({ k, up: s.k === k ? !s.up : k === 'product' || k === 'platform' }))}>{l}{sort.k === k ? (sort.up ? ' ↑' : ' ↓') : ''}</button></th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/5">
            {rows.map((s) => {
              const ch = s.prevUnits ? (s.units - s.prevUnits) / s.prevUnits : null;
              return (
                <tr key={`${s.platform}|${s.sku}`}>
                  <td className={cn(td, 'max-w-72')}><div className="truncate" title={s.product}>{s.product}</div><div className={muted}>{s.sku}</div></td>
                  <td className={td}>{s.platform}</td><td className={td}>{money(s.revenue, b.currency)}</td><td className={td}>{int(s.units)}</td>
                  <td className={cn(td, ch == null ? '' : ch < -0.2 ? 'text-red-700 dark:text-red-300' : ch > 0.1 ? 'text-emerald-700 dark:text-emerald-300' : '')}>{ch == null ? '—' : `${ch >= 0 ? '+' : ''}${Math.round(ch * 100)}%`}</td>
                  <td className={td}>{money(s.adSpend, b.currency)}</td><td className={td}>{s.adSales ? `${Math.round((s.adSpend / s.adSales) * 100)}%` : s.adSpend ? 'No ad sales' : '—'}</td><td className={td}>{int(s.stock)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
