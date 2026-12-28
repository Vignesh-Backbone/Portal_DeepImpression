import * as XLSX from 'xlsx';
import { monthLabel, sheetOf } from './pnl';
import type { PnlView } from './data';

const safe = (v: string | null) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/** The P&L as an Excel file: the monthly sheet as on the page, then every product for the whole period. */
export function pnlBook(p: PnlView, title: string, currency: string): Buffer {
  const wb = XLSX.utils.book_new();
  const head = ['', ...p.monthKeys.map(monthLabel), 'Total'];
  const body = sheetOf(p).map((r) => (r.kind === 'head' ? [r.label.toUpperCase()] : [r.label, ...r.values, r.total, r.about ?? '']));
  const a = XLSX.utils.aoa_to_sheet([[safe(title)], [`Profit and loss by month, in ${currency}. From Amazon's payout statements, by the day Amazon posted each amount.`], [], [...head, 'What it is'], ...body]);
  a['!cols'] = [{ wch: 40 }, ...p.monthKeys.map(() => ({ wch: 14 })), { wch: 14 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, a, 'P&L by month');
  const b = XLSX.utils.aoa_to_sheet([
    ['Product', 'SKU', 'ASIN', 'Units paid out', 'Product sales', 'Refunds', 'Amazon charges and other', 'Left after Amazon', 'Cost per unit', 'Cost of goods', 'Profit', 'Profit % of sales'],
    ...p.products.map((r) => [safe(p.names[r.sku]?.name ?? null), safe(r.sku), p.names[r.sku]?.asin ?? null, r.units, r.sales, r.refunds, r.charges, r.net, r.cost, r.costOfGoods, r.profit, r.margin]),
  ]);
  b['!cols'] = [{ wch: 50 }, { wch: 24 }, { wch: 14 }, ...Array.from({ length: 9 }, () => ({ wch: 16 }))];
  XLSX.utils.book_append_sheet(wb, b, 'By product');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
