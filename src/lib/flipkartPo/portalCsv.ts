/**
 * Blinkit's own exports from the Partners Biz portal, read column by column (Vineeth, 28 Dec 2026: the PO, delivery
 * and payment files are uploaded and must fill the tracker). These hold hundreds of rows, so they are not given to
 * Claude: a file whose headings are one of the two layouts below is read exactly.
 *
 *   PO details          one row per product of a PO: po_number, facility_name, order_date, appointment_date,
 *                       expiry_date, po_state, item_id, name, units_ordered, total_grn_quantity, landing_rate, total_amount
 *   Delivery / payments one row per invoice: invoice_id, invoice_date, po_number, invoice_amount_after_tax, grn_date,
 *                       total_grn_amount, total_grn_quantity, tds_amount, payment_date, payment_amount, utr_number
 *
 * Times in the files are UTC; the day is the day in India. Nothing here touches the network or the database.
 */
import { r2 } from '@/lib/retail/math';
import { cleanPoNo, type PoLine } from './rules';
import type { PortalFound, PortalPayment, PortalPo, PortalSupply } from './portalRules';

type Cells = Record<string, unknown>;
const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => { const t = s(v).replace(/[,₹\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
const pos = (v: unknown) => { const x = n(v); return x != null && x > 0 ? x : null; };

/** The day in India of "2026-10-17 11:00:00 +0000 UTC", "2026-12-24 00:00:00+00:00" or "2026-12-27". */
export function istDay(v: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s(v));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)) + (m[4] ? 5.5 * 3600_000 : 0);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

const has = (rows: Cells[], ...cols: string[]) => !!rows.length && cols.every((c) => c in rows[0]);

/** What one sheet holds, or null when it is not one of Blinkit's two layouts. */
export function blinkitExport(fileName: string, rows: Cells[]): PortalFound | null {
  if (has(rows, 'po_number', 'order_date', 'item_id', 'units_ordered', 'total_amount')) {
    const by = new Map<string, PortalPo & { received: number; states: Set<string>; lines: PoLine[] }>();
    for (const r of rows) {
      const poNo = cleanPoNo(s(r.po_number));
      if (!/^(?=.*\d)[A-Z0-9/_-]{4,60}$/.test(poNo)) continue;
      const p = by.get(poNo) ?? { platform: 'BLINKIT' as const, poNo, poDate: istDay(r.order_date), expiryDate: istDay(r.expiry_date), paymentDays: null, brand: s(r.manufacturer_name) || s(r.vendor_name) || null,
        location: s(r.facility_name) || null, value: 0, units: 0, file: fileName, deliveryDate: istDay(r.appointment_date), lines: [], received: 0, states: new Set<string>() };
      p.value = r2((p.value ?? 0) + (n(r.total_amount) ?? 0)); p.units = (p.units ?? 0) + (n(r.units_ordered) ?? 0); p.received += n(r.total_grn_quantity) ?? 0;
      p.deliveryDate ??= istDay(r.appointment_date);
      p.states.add(s(r.po_state).toLowerCase());
      if (p.lines.length < 300) p.lines.push({ sku: s(r.item_id), name: [s(r.name), s(r.uom_text)].filter(Boolean).join(' '), qty: n(r.units_ordered) ?? 0, price: pos(r.landing_rate) });
      by.set(poNo, p);
    }
    return { supplies: [], payments: [], pos: [...by.values()].map(({ received, states, ...p }) => ({ ...p, value: p.value || null, units: p.units || null,
      // expired on the portal with nothing received: it was never supplied
      expired: states.has('expired') && received <= 0 })) };
  }
  if (has(rows, 'invoice_id', 'po_number', 'grn_date', 'total_grn_amount', 'payment_amount')) {
    const supplies: PortalSupply[] = [], payments: PortalPayment[] = [];
    for (const r of rows) {
      const poNo = cleanPoNo(s(r.po_number)), invoiceNo = s(r.invoice_id);
      if (!/^(?=.*\d)[A-Z0-9/_-]{4,60}$/.test(poNo) || !invoiceNo) continue;
      const grnValue = pos(r.total_grn_amount);
      supplies.push({ poNo, invoiceNo, invoiceDate: istDay(r.invoice_date), invoiceValue: pos(r.invoice_amount_after_tax), units: pos(r.total_grn_quantity), grnNo: null, grnDate: istDay(r.grn_date), grnValue: grnValue == null ? null : r2(grnValue), file: fileName });
      const amount = pos(r.payment_amount);
      if (amount) payments.push({ poNo, invoiceNo, date: istDay(r.payment_date), amount, utr: s(r.utr_number) || null, file: fileName, settles: /^paid$/i.test(s(r.due_status)), tds: pos(r.tds_amount) });
    }
    return { pos: [], supplies, payments };
  }
  return null;
}

/** Several files as one list: a PO, an invoice or a payment that two files both carry is taken once. */
export function mergeFound(list: PortalFound[]): PortalFound {
  const pos = new Map<string, PortalPo>(), supplies = new Map<string, PortalSupply>(), payments = new Map<string, PortalPayment>();
  for (const f of list) {
    for (const p of f.pos) if (!pos.has(p.poNo)) pos.set(p.poNo, p);
    for (const x of f.supplies) { const k = `${x.poNo}|${cleanPoNo(x.invoiceNo ?? '')}|${x.invoiceNo ? '' : `${x.grnNo}|${x.grnDate}`}`; if (!supplies.has(k)) supplies.set(k, x); }
    for (const x of f.payments) { const k = `${x.poNo}|${cleanPoNo(x.invoiceNo ?? '')}|${x.utr ?? ''}|${x.date}|${x.amount}`; if (!payments.has(k)) payments.set(k, x); }
  }
  return { pos: [...pos.values()], supplies: [...supplies.values()], payments: [...payments.values()] };
}
