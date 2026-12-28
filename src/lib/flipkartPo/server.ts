/** Marketplace PO tracker (Flipkart Minutes, Blinkit): who may use it, saving, files and escalating. The rules are in rules.ts. */
import { NextResponse } from 'next/server';
import type { FlipkartPo, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, type AuthenticatedUser } from '@/lib/requireAuth';
import { canUseWms } from '@/lib/wms/access';
import { fyFolder, getStore } from '@/lib/finance/store';
import { safeFileName, sniffFile } from '@/lib/fileSafety';
import { sendEmail } from '@/lib/mailer';
import { createNotification } from '@/lib/notifications';
import { CASE_MAILBOX } from '@/lib/caseMail';
import { arr, istToday, json, obj } from '@/lib/retail/server';
import { PLATFORMS, PO_PEOPLE, WASEEM, clientFor, escalationMail, invStage, platformOf, raisedAt, type Grn, type Invoice, type Platform, type PoFacts, type Receipt } from './rules';

export class PoError extends Error { constructor(message: string, public status = 400) { super(message); } }
export const bad = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

/** Admins, the Operations and Warehousing teams (Waseem's team), and the people named in PO_PEOPLE. */
export const canUsePos = (u: Pick<AuthenticatedUser, 'id' | 'role' | 'department'>) => PO_PEOPLE.includes(u.id) || canUseWms(u);

export async function requirePos(write = false): Promise<{ user: AuthenticatedUser; error: null } | { user: null; error: NextResponse }> {
  const a = await requireAuth();
  if (a.error) return { user: null, error: a.error };
  if (!canUsePos(a.user)) return { user: null, error: bad('The PO tracker is for admins and the Operations team.', 403) };
  if (write && a.user.viewingAs) return { user: null, error: bad('Not while viewing as someone else.', 403) };
  return { user: a.user, error: null };
}

/** The PO's invoices. A PO that took its GRN before invoices were added (24 Dec 2026) is read as one invoice; the first change saves it as one. */
export function invoicesOf(p: FlipkartPo): Invoice[] {
  const list = arr<Invoice>(p.invoices), grn = obj<Grn>(p.grn);
  if (list.length || !grn) return list;
  return [{ id: 'first', no: 'Not given', date: grn.date, value: grn.value, units: grn.units, grn, dueOn: p.dueOn, receipts: arr<Receipt>(p.receipts),
    escalatedAt: p.escalatedAt?.toISOString() ?? null, escalation: obj<Invoice['escalation'] & object>(p.escalation), by: grn.by, at: grn.at }];
}
/** A PO as the pages get it. */
export const view = (p: FlipkartPo) => ({ ...p, invoices: invoicesOf(p) });

export const factsOf = (p: FlipkartPo): PoFacts & { id: string; poNo: string; brandName: string; poDate: string; platform: Platform } => ({
  platform: platformOf(p.platform), id: p.id, poNo: p.poNo, brandName: p.brandName, poDate: p.poDate, needsCheck: p.needsCheck, deliveryDate: p.deliveryDate,
  value: p.value, invoices: invoicesOf(p), cancelledAt: p.cancelledAt,
});

/** The client a PO is for: the one the person picked (it must exist), else the one its brand name means. */
export async function linkClient(brandName: string, picked?: string | null): Promise<string | null> {
  if (picked === null) return null;
  if (picked) {
    if (!(await prisma.client.findUnique({ where: { id: picked }, select: { id: true } }))) throw new PoError('That client was not found.');
    return picked;
  }
  return clientFor(brandName, await prisma.client.findMany({ select: { id: true, name: true } }));
}

export const logLine = (by: string, text: string) => ({ at: new Date().toISOString(), by, text });

/** Saves a change with its line in the history. Refused when someone else changed the PO since it was read. */
export async function changePo(p: FlipkartPo, data: Prisma.FlipkartPoUpdateManyMutationInput, by: string, text: string): Promise<FlipkartPo> {
  const r = await prisma.flipkartPo.updateMany({ where: { id: p.id, updatedAt: p.updatedAt }, data: { ...data, log: json([...arr(p.log), logLine(by, text)].slice(-200)) } });
  if (!r.count) throw new PoError('Someone else has just changed this PO. Close it, open it again and retry.', 409);
  return (await prisma.flipkartPo.findUnique({ where: { id: p.id } }))!;
}

// ── Files on Drive ───────────────────────────────────────────────────────────

export interface PoFile { kind: 'PO' | 'INVOICE' | 'GRN_SLIP' | 'PAYMENT' | 'OTHER'; /** the invoice it belongs to */ inv?: string; fileId: string; name: string; mime: string; size: number; at: string; by: string }
export const FILE_KINDS: PoFile['kind'][] = ['PO', 'INVOICE', 'GRN_SLIP', 'PAYMENT', 'OTHER'];
const MIME: Record<string, string> = { pdf: 'application/pdf', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', zip: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ole: 'application/vnd.ms-excel' };

/** Saves a document to Finance/<year>/Flipkart POs (or Blinkit POs)/<PO number>. PDF, pictures and Excel, told by content, up to 10 MB. */
export async function savePoFile(p: { poNo: string; poDate: string; platform?: string | null }, kind: PoFile['kind'], fileName: string, body: Buffer, by: string): Promise<PoFile> {
  if (body.length > 10 * 1024 * 1024) throw new PoError('Files must be under 10 MB.');
  const mime = MIME[sniffFile(body) ?? ''];
  if (!mime) throw new PoError('Upload a PDF, a picture or an Excel file.');
  const store = getStore(), ready = await store.ready();
  if (!ready.ok) throw new PoError(ready.reason ?? 'Google Drive is not connected for Finance.', 503);
  const saved = await store.save([fyFolder(p.poDate), `${PLATFORMS[platformOf(p.platform)].short} POs`, safeFileName(p.poNo)], `${kind}-${safeFileName(fileName)}`, mime, body);
  return { kind, fileId: saved.id, name: saved.name, mime, size: body.length, at: new Date().toISOString(), by };
}

// ── Settings and escalation ──────────────────────────────────────────────────


export async function poSettings() {
  return (await prisma.flipkartPoSettings.findUnique({ where: { id: 'singleton' } })) ?? { id: 'singleton', contacts: [] as string[], autoEscalate: false, updatedByName: null, updatedAt: new Date(0) };
}

/** Saves the PO's invoices with one of them changed (or removed, when `next` is null). */
export const withInvoice = (p: FlipkartPo, id: string, next: Invoice | null) => json(invoicesOf(p).flatMap((i) => (i.id === id ? (next ? [next] : []) : [i])));

/**
 * Flipkart: mails Flipkart Minutes about one unpaid invoice, with info@ and Waseem in copy. The invoice is marked first,
 * so two clicks send once. Blinkit: nothing is sent, the person has raised the payment query on the Partners Biz portal.
 */
export async function escalate(p: FlipkartPo, invoiceId: string, by: string): Promise<FlipkartPo> {
  const today = istToday(), facts = factsOf(p), inv = facts.invoices.find((i) => i.id === invoiceId);
  if (!inv) throw new PoError('That invoice was not found.', 404);
  if (p.cancelledAt || p.needsCheck || !['DUE', 'ESCALATE', 'ESCALATED'].includes(invStage(inv, today))) throw new PoError('This payment is not due, so there is nothing to escalate.');
  const at = new Date(), count = (inv.escalation?.count ?? 0) + 1;
  const mark = (to: string[]) => withInvoice(p, inv.id, { ...inv, escalatedAt: at.toISOString(), escalation: { at: at.toISOString(), by, to, count } });
  if (PLATFORMS[facts.platform].escalation === 'PORTAL') return changePo(p, { invoices: mark([PLATFORMS[facts.platform].raise]) }, by, `Invoice ${inv.no}: payment query raised ${raisedAt(PLATFORMS[facts.platform].raise)}`);
  const { contacts } = await poSettings();
  if (!contacts.length) throw new PoError('Add the Flipkart Minutes contacts first (Escalation contacts).');
  if (!process.env.SMTP_HOST) throw new PoError('Email is not set up in Desk.', 503);
  const waseem = await prisma.user.findUnique({ where: { id: WASEEM }, select: { email: true, isActive: true } });
  const cc = [CASE_MAILBOX, ...(waseem?.isActive && waseem.email ? [waseem.email] : [])];
  const marked = await changePo(p, { invoices: mark(contacts) }, by, `Invoice ${inv.no}: escalated to Flipkart Minutes (${contacts.join(', ')})`);
  const mail = escalationMail({ ...facts, location: p.location, paymentDays: p.paymentDays }, inv, today);
  try { await sendEmail({ to: contacts.join(', '), cc: cc.join(', '), replyTo: cc.join(', '), ...mail }); }
  catch (e) {
    console.error('flipkart escalation', p.poNo, (e as Error).message);
    await changePo(marked, { invoices: withInvoice(marked, inv.id, inv) }, by, 'The escalation mail could not be sent');
    throw new PoError('The mail could not be sent, so the invoice is not marked as escalated. Try again.', 502);
  }
  return marked;
}

/** The same note to several people; the person who did it is left out. */
export async function tell(ids: string[], title: string, body: string, link: string, email: boolean, except?: string) {
  for (const id of new Set(ids)) if (id !== except) await createNotification(id, 'SYSTEM', title, body, link, { email });
}
