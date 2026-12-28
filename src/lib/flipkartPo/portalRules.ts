/**
 * "Upload portal files" in the PO tracker (Vineeth, 28 Dec 2026: "give an option to Afaque to upload portal POs,
 * payments and GRN details so that all data is populated"). The ops team downloads the PO list, the GRN report and the
 * payment advice from the marketplace's portal and uploads them; Desk reads them and fills the tracker.
 *
 * This file is the rules: what was read is laid over the POs in memory, step by step, with the same checks as typing
 * each entry by hand. The same function makes the preview the person sees and the save that follows it, so what is
 * saved is what was shown. No database, no network.
 */
import { r2 } from '@/lib/retail/math';
import { PLATFORMS, PLATFORM_KEYS, cleanPoNo, dueDate, moneyOf, type Invoice, type Platform, type PoLine, type Receipt } from './rules';

export interface PortalPo { platform: Platform; poNo: string; poDate: string | null; expiryDate: string | null; paymentDays: number | null; brand: string | null; location: string | null; value: number | null; units: number | null; file: string | null;
  /** from a portal export: the appointment day, the products, and whether it expired there with nothing received */ deliveryDate?: string | null; lines?: PoLine[]; expired?: boolean }
/** One supply against a PO as the portal shows it: the invoice, and the GRN once the goods were received. */
export interface PortalSupply { poNo: string; invoiceNo: string | null; invoiceDate: string | null; invoiceValue: number | null; units: number | null; grnNo: string | null; grnDate: string | null; grnValue: number | null; file: string | null }
export interface PortalPayment { poNo: string | null; invoiceNo: string | null; date: string | null; amount: number | null; utr: string | null; file: string | null;
  /** the marketplace shows the invoice as paid in full by this, less the tax it held back (TDS) */ settles?: boolean; tds?: number | null }
export interface PortalFound { pos: PortalPo[]; supplies: PortalSupply[]; payments: PortalPayment[] }

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e10 ? v : null);
const poNoOf = (v: unknown) => { const n = cleanPoNo(typeof v === 'string' ? v : ''); return /^(?=.*\d)[A-Z0-9/_-]{4,60}$/.test(n) ? n : null; };
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === 'object') : []);

/**
 * What was read, checked field by field. It takes Claude's answer, and the same list when the page sends it back to be
 * saved: a PO number must look like one, a date must be a real day, an amount must be a positive number. At most 500
 * of each.
 */
export function acceptPortal(answer: unknown): PortalFound {
  const x = (answer && typeof answer === 'object' ? answer : {}) as Record<string, unknown>;
  const pos = new Map<string, PortalPo>();
  for (const p of list(x.purchase_orders ?? x.pos)) {
    const poNo = poNoOf(p.po_number ?? p.poNo), by = p.issued_by ?? p.platform, days = p.payment_terms_days ?? p.paymentDays;
    if (!poNo || !(PLATFORM_KEYS as unknown[]).includes(by) || pos.has(poNo)) continue;
    pos.set(poNo, { platform: by as Platform, poNo, poDate: isDay(p.po_date ?? p.poDate) ? ((p.po_date ?? p.poDate) as string) : null, expiryDate: isDay(p.expiry_date ?? p.expiryDate) ? ((p.expiry_date ?? p.expiryDate) as string) : null,
      paymentDays: typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 180 ? days : null, brand: str(p.brand, 80), location: str(p.delivery_location ?? p.location, 200),
      value: amount(p.total_value ?? p.value), units: amount(p.total_units ?? p.units), file: str(p.file_name ?? p.file, 200),
      deliveryDate: isDay(p.deliveryDate) ? p.deliveryDate : null, expired: p.expired === true,
      lines: list(p.lines).slice(0, 300).map((l) => ({ sku: str(l.sku, 80) ?? '', name: str(l.name, 200) ?? '', qty: amount(l.qty) ?? 0, price: amount(l.price) })).filter((l) => l.sku || l.name) });
  }
  const supplies: PortalSupply[] = [];
  for (const s of list(x.supplies)) {
    const poNo = poNoOf(s.po_number ?? s.poNo);
    if (!poNo) continue;
    const day = (a: unknown, b: unknown) => (isDay(a ?? b) ? ((a ?? b) as string) : null);
    supplies.push({ poNo, invoiceNo: str(s.invoice_number ?? s.invoiceNo, 60), invoiceDate: day(s.invoice_date, s.invoiceDate), invoiceValue: amount(s.invoice_value ?? s.invoiceValue), units: amount(s.units),
      grnNo: str(s.grn_number ?? s.grnNo, 60), grnDate: day(s.grn_date, s.grnDate), grnValue: amount(s.grn_value ?? s.grnValue), file: str(s.file_name ?? s.file, 200) });
  }
  const payments: PortalPayment[] = [];
  for (const p of list(x.payments)) {
    const pay: PortalPayment = { poNo: poNoOf(p.po_number ?? p.poNo), invoiceNo: str(p.invoice_number ?? p.invoiceNo, 60), date: isDay(p.payment_date ?? p.date) ? ((p.payment_date ?? p.date) as string) : null,
      amount: amount(p.amount), utr: str(p.utr, 60), file: str(p.file_name ?? p.file, 200), settles: p.settles === true, tds: amount(p.tds) };
    if (pay.poNo || pay.invoiceNo) payments.push(pay);
  }
  return { pos: [...pos.values()].slice(0, 500), supplies: supplies.slice(0, 500), payments: payments.slice(0, 500) };
}

/** A PO as the steps see it. `id` is null for one the upload adds. */
export interface PoState {
  id: string | null; poNo: string; platform: Platform; poDate: string; paymentDays: number; needsCheck: boolean; cancelled: boolean; deliveryDate?: string | null; invoices: Invoice[];
  /** set on a PO the upload adds */ added?: PortalPo;
}
export type StepKind = 'PO' | 'INVOICE' | 'GRN' | 'PAYMENT';
export interface Step { kind: StepKind; poNo: string; text: string; /** it will be (or was) saved */ ok: boolean; /** why not, or a note on what was assumed */ why?: string; file: string | null; /** the invoice a GRN or payment went on */ invoiceId?: string }
export interface Laid { steps: Step[]; /** the POs with something to save, as they are after it */ changed: PoState[] }

const rs = (v: number) => `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const same = (a: string, b: string) => cleanPoNo(a) === cleanPoNo(b);
const near = (a: number, b: number) => Math.abs(a - b) <= 1;

/**
 * Lays what was read over the POs. Each PO, invoice, GRN and payment is one step, taken only when it passes the checks
 * a person's own entry would; the rest say why not. An entry already in the tracker is never added twice or changed.
 */
export function layPortal(current: PoState[], found: PortalFound, today: string, by: string, newId: () => string, now = new Date().toISOString()): Laid {
  const pos = new Map(current.map((p) => [p.poNo, { ...p, invoices: p.invoices.map((i) => ({ ...i, receipts: [...i.receipts] })) }]));
  const touched = new Set<string>(), steps: Step[] = [];
  // an entry on a PO nobody has checked yet: saving it is the check, and the person is told so
  const say = (s: Step) => { steps.push(s.ok && !s.why && pos.get(s.poNo)?.needsCheck ? { ...s, why: 'This PO was still to be checked: saving marks it checked' } : s); if (s.ok) touched.add(s.poNo); };

  for (const p of found.pos) {
    const text = `PO ${p.poNo}${p.poDate ? ` of ${p.poDate}` : ''}${p.value ? `, ${rs(p.value)}` : ''}`;
    const old = pos.get(p.poNo);
    // a PO already here takes only what it lacks: its delivery date
    if (old && p.deliveryDate && !old.deliveryDate && !old.cancelled && p.deliveryDate >= old.poDate) { old.deliveryDate = p.deliveryDate; say({ kind: 'PO', poNo: p.poNo, text: `PO ${p.poNo}: delivery date ${p.deliveryDate}`, ok: true, file: p.file }); continue; }
    if (old) { say({ kind: 'PO', poNo: p.poNo, text, ok: false, why: 'Already in the tracker', file: p.file }); continue; }
    if (p.poDate && p.poDate > today) { say({ kind: 'PO', poNo: p.poNo, text, ok: false, why: 'The PO date is in the future: check the file', file: p.file }); continue; }
    pos.set(p.poNo, { id: null, poNo: p.poNo, platform: p.platform, poDate: p.poDate ?? today, paymentDays: p.paymentDays ?? PLATFORMS[p.platform].days, needsCheck: false, cancelled: false, deliveryDate: p.deliveryDate && p.deliveryDate >= (p.poDate ?? today) ? p.deliveryDate : null, invoices: [], added: p });
    say({ kind: 'PO', poNo: p.poNo, text, ok: true, why: !p.poDate ? 'The PO date was not in the file: today is used' : p.expired ? 'Expired on the portal with nothing received: added as cancelled, unless this upload has an invoice for it' : undefined, file: p.file });
  }

  const byDay = <T,>(l: T[], d: (x: T) => string | null) => [...l].sort((a, b) => (d(a) ?? '9999').localeCompare(d(b) ?? '9999'));
  for (const s of byDay(found.supplies, (x) => x.invoiceDate ?? x.grnDate)) {
    const po = pos.get(s.poNo), skip = (kind: StepKind, text: string, why: string) => say({ kind, poNo: s.poNo, text, ok: false, why, file: s.file });
    const label = s.invoiceNo ? `Invoice ${s.invoiceNo}` : s.grnNo ? `GRN ${s.grnNo}` : 'Supply';
    if (!po) { skip(s.grnDate ? 'GRN' : 'INVOICE', label, `PO ${s.poNo} is not in the tracker: upload the PO first`); continue; }
    if (po.cancelled) { skip(s.grnDate ? 'GRN' : 'INVOICE', label, 'This PO is cancelled'); continue; }
    let inv = s.invoiceNo ? po.invoices.find((i) => same(i.no, s.invoiceNo!)) : undefined;
    if (!inv && !s.invoiceNo) {
      const open = po.invoices.filter((i) => !i.grn);
      if (open.length === 1) inv = open[0];
      else { skip('GRN', label, po.invoices.length ? 'The file gives no invoice number and the PO has more than one invoice it could be: add this GRN by hand' : 'The file gives no invoice number: add the invoice first'); continue; }
    }
    if (!inv) {
      const date = s.invoiceDate ?? s.grnDate, value = s.invoiceValue ?? s.grnValue, text = `Invoice ${s.invoiceNo}${date ? ` of ${date}` : ''}${value ? `, ${rs(value)}` : ''}`;
      if (!date || !value) { skip('INVOICE', text, 'The file does not give its date or its value'); continue; }
      if (date > today) { skip('INVOICE', text, 'The invoice date is in the future'); continue; }
      if (date < po.poDate) { skip('INVOICE', text, `The invoice date is before the PO date (${po.poDate})`); continue; }
      inv = { id: newId(), no: s.invoiceNo!, date, value, units: s.units, grn: null, dueOn: null, receipts: [], escalatedAt: null, escalation: null, by, at: now };
      po.invoices.push(inv);
      const assumed = [!s.invoiceDate && 'its date is taken from the GRN date', !s.invoiceValue && 'its value is taken from the GRN value'].filter(Boolean).join('; ');
      say({ kind: 'INVOICE', poNo: po.poNo, text, ok: true, why: assumed ? `Not in the file: ${assumed}` : undefined, file: s.file, invoiceId: inv.id });
    }
    if (!s.grnDate && !s.grnValue) continue;
    const text = `GRN${s.grnNo ? ` ${s.grnNo}` : ''} on invoice ${inv.no}${s.grnDate ? `, ${s.grnDate}` : ''}${s.grnValue ? `, ${rs(s.grnValue)}` : ''}`;
    if (inv.grn) { skip('GRN', text, near(inv.grn.value, s.grnValue ?? inv.grn.value) && inv.grn.date === (s.grnDate ?? inv.grn.date) ? 'Already in the tracker' : `This invoice already has a GRN (${inv.grn.date}, ${rs(inv.grn.value)}): correct it by hand if the file is right`); continue; }
    if (!s.grnDate || !s.grnValue) { skip('GRN', text, 'The file does not give the GRN date or its value'); continue; }
    if (s.grnDate > today) { skip('GRN', text, 'The GRN date is in the future'); continue; }
    if (s.grnDate < inv.date) { skip('GRN', text, `The GRN date is before the invoice date (${inv.date})`); continue; }
    inv.grn = { date: s.grnDate, no: s.grnNo, value: s.grnValue, units: s.units, by, at: now };
    inv.dueOn = dueDate(s.grnDate, po.paymentDays);
    say({ kind: 'GRN', poNo: po.poNo, text: `${text}. Payment due ${inv.dueOn}`, ok: true, file: s.file, invoiceId: inv.id });
  }

  for (const p of byDay(found.payments, (x) => x.date)) {
    const text = `Payment${p.amount ? ` ${rs(p.amount)}` : ''}${p.date ? ` on ${p.date}` : ''}${p.utr ? `, UTR ${p.utr}` : ''}${p.invoiceNo ? `, invoice ${p.invoiceNo}` : ''}`;
    const skip = (why: string, poNo = p.poNo ?? '') => say({ kind: 'PAYMENT', poNo, text, ok: false, why, file: p.file });
    const scope = p.poNo ? (pos.has(p.poNo) ? [pos.get(p.poNo)!] : []) : [...pos.values()];
    if (p.poNo && !scope.length) { skip(`PO ${p.poNo} is not in the tracker: upload the PO first`); continue; }
    const isSame = (r: Receipt) => !!((p.utr && r.utr && same(r.utr, p.utr)) || (p.date && p.amount && r.date === p.date && near(r.amount, p.amount)));
    // a payment that names no invoice and is already on one of the PO's invoices (which may be fully paid by it)
    if (!p.invoiceNo && scope.some((po) => po.invoices.some((i) => i.receipts.some(isSame)))) { skip('Already in the tracker'); continue; }
    const hits = scope.flatMap((po) => po.invoices.filter((i) => (p.invoiceNo ? same(i.no, p.invoiceNo) : !!i.grn && moneyOf(i).outstanding > 0)).map((inv) => ({ po, inv })));
    if (hits.length !== 1) { skip(!hits.length ? (p.invoiceNo ? `Invoice ${p.invoiceNo} is not in the tracker` : 'No invoice with a GRN is waiting for a payment on this PO') : 'More than one invoice it could be for: add this payment by hand'); continue; }
    const { po, inv } = hits[0];
    if (po.cancelled) { skip('This PO is cancelled', po.poNo); continue; }
    if (!p.amount || !p.date) { skip('The file does not give the amount or the date', po.poNo); continue; }
    if (inv.receipts.some(isSame)) { skip('Already in the tracker', po.poNo); continue; }
    if (!inv.grn) { skip('This invoice has no GRN yet: add the GRN first', po.poNo); continue; }
    if (p.date > today) { skip('The payment date is in the future', po.poNo); continue; }
    const left = moneyOf(inv).outstanding;
    if (left <= 0) { skip('This invoice is already fully paid', po.poNo); continue; }
    if (p.amount > left + 1) { skip(`It is more than the ${rs(left)} pending on the invoice`, po.poNo); continue; }
    const r: Receipt = { id: newId(), date: p.date, amount: r2(p.amount), utr: p.utr, note: `From the portal file${p.tds ? `. Tax held back (TDS) ${rs(p.tds)}` : ''}`, settles: !!p.settles, by, at: now };
    inv.receipts.push(r);
    say({ kind: 'PAYMENT', poNo: po.poNo, text: `${text}${p.invoiceNo ? '' : `, invoice ${inv.no}`}`, ok: true, file: p.file, invoiceId: inv.id });
  }
  return { steps, changed: [...touched].map((n) => pos.get(n)!).filter(Boolean) };
}
