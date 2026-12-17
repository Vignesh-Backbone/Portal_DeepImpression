import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { requireWms, bad } from '@/lib/wms/access';
import { buildPool, platformsOf } from '@/lib/wms/pool';
import { createFromWorkbook, poolSettings, readBook, sheetUrl } from '@/lib/wms/poolSheet';
import { addItem, allocate, bookShipment, cancelInward, cancelPlan, confirmDay, dailyDispatch, deliver, dispatch, editItem, expectInward, inspect, mapSku, markDamaged, moveStock, receiveInward, recordReturn, reverseDaily, skipDrafts, splitD2C, undoEntry } from '@/lib/wms/poolStore';
import { OLD_D2C } from '@/lib/wms/pool';
import { binOf, type ItemInput } from '@/lib/wms/locations';
import { pullOrders } from '@/lib/wms/orderPull';
import { shiprocketCheck, shiprocketPickups, shiprocketReady } from '@/lib/wms/shiprocket';
import { istDayKey } from '@/lib/recurringSchedule';
import { fail, readForm, text, whole } from '@/lib/wms/poolAccess';
import { sendClientInvite } from '@/lib/clientPortal/invite';

/** People an owner put on the "wmsclients" list (in the user's moduleAccess) may add the warehouse client's logins and set their platforms. */
const WMS_CLIENTS_MODULE = 'wmsclients';
const mayManageLogins = async (u: { id: string; role: string }) => u.role === 'ADMIN' || !!(await prisma.user.findUnique({ where: { id: u.id }, select: { moduleAccess: true } }))?.moduleAccess?.includes(WMS_CLIENTS_MODULE);

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const GROUP = 'Jins Group (Jins · Nibit · Brandex)';

/** The shared warehouse pool: stock by platform, shipment plans, inwards, and who on the client side sees what. */
export async function GET() {
  const { user, error } = await requireWms();
  if (error) return error;
  try {
    const settings = await poolSettings();
    const book = await readBook();
    if (!book) return NextResponse.json({ data: { setup: false, admin: user.role === 'ADMIN' } });
    const manage = await mayManageLogins(user);
    const pocs = manage && settings.clientId ? await prisma.clientUser.findMany({ where: { clientId: settings.clientId }, select: { id: true, name: true, email: true, isActive: true, platforms: true }, orderBy: { name: 'asc' } }) : [];
    return NextResponse.json({ data: { setup: true, admin: user.role === 'ADMIN', manage, sheetUrl: user.role === 'ADMIN' ? sheetUrl(settings.sheetId!) : null, clientId: settings.clientId, pool: buildPool(book), pocs, shiprocket: shiprocketReady(), pickups: settings.pickups } });
  } catch (e) { return fail(e); }
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireWms();
  if (error) return error;
  const { data, file } = await readForm(req);
  const admin = user.role === 'ADMIN';
  try {
    switch (data.action) {
      case 'setup': {
        if (!admin) return bad('Only an admin can set up the warehouse database.', 403);
        if ((await poolSettings()).sheetId) return bad('The warehouse database is already set up.');
        const f = await file('workbook');
        if (!f || !/\.xlsx$/i.test(f.name) || f.body.length > 8 * 1024 * 1024) return bad('Attach the starting workbook (.xlsx, under 8 MB).');
        const id = await createFromWorkbook(f.body, 'Backbone WMS – Database (Jins · Nibit · Brandex)');
        let { clientId } = await poolSettings();
        if (!clientId) {
          const client = (await prisma.client.findFirst({ where: { name: GROUP }, select: { id: true } })) ?? (await prisma.client.create({ data: { name: GROUP, notes: 'Warehouse client: one shared stock pool for Jins, Nibit and Brandex, split by platform.' }, select: { id: true } }));
          clientId = client.id;
          await prisma.companySettings.update({ where: { id: 'singleton' }, data: { wmsPoolClientId: clientId } });
        }
        await createAuditLog(user.id, 'WMS_POOL_SETUP', clientId, 'Client', { sheet: { before: null, after: id } });
        return NextResponse.json({ data: { ok: true } });
      }
      case 'allocate':
        await allocate(user.name, text(data.code), text(data.platform), whole(data.qty), text(data.note));
        break;
      case 'book': {
        const lines = Array.isArray(data.lines) ? data.lines.map((l) => ({ code: text((l as { code?: unknown })?.code), qty: whole((l as { qty?: unknown })?.qty) })) : [];
        const no = await bookShipment(user.name, { platform: text(data.platform), entity: text(data.entity), po: text(data.po), invoiceNo: text(data.invoiceNo), invoiceDate: text(data.invoiceDate), ewayBill: text(data.ewayBill), appointmentId: text(data.appointmentId), appointmentDate: text(data.appointmentDate), appointmentTime: text(data.appointmentTime), shipTo: text(data.shipTo), notes: text(data.notes, 500), lines }, { plan: await file('plan'), invoice: await file('invoice'), eway: await file('eway') }, null);
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'dispatch':
        await dispatch(user.name, text(data.no), { date: text(data.date), transporter: text(data.transporter), vehicle: text(data.vehicle) });
        break;
      case 'deliver': {
        const received: Record<string, number> = {};
        for (const [k, v] of Object.entries((data.received ?? {}) as Record<string, unknown>)) received[k] = whole(v);
        await deliver(user.name, text(data.no), { date: text(data.date), grnNo: text(data.grnNo), received, notes: text(data.notes, 300) }, await file('grn'));
        break;
      }
      case 'cancel':
        await cancelPlan(user.name, text(data.no), null);
        break;
      case 'receive': {
        const lines = Array.isArray(data.lines) ? data.lines.map((l) => { const x = l as Record<string, unknown>; return { code: text(x.code), invoiced: whole(x.invoiced) || 0, received: whole(x.received) || 0, unsellable: whole(x.unsellable) || 0, ...(typeof x.platform === 'string' ? { platform: text(x.platform) } : {}) }; }) : [];
        const no = await receiveInward(user.name, { inwardNo: text(data.inwardNo), supplier: text(data.supplier), invoiceNo: text(data.invoiceNo), invoiceDate: text(data.invoiceDate), date: text(data.date), grnNo: text(data.grnNo), notes: text(data.notes, 500), lines });
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'expect': {
        const lines = Array.isArray(data.lines) ? data.lines.map((l) => { const x = l as Record<string, unknown>; return { code: text(x.code), qty: whole(x.qty), boxes: whole(x.boxes), platform: text(x.platform) }; }) : [];
        const no = await expectInward(user.name, { supplier: text(data.supplier), invoiceNo: text(data.invoiceNo), invoiceDate: text(data.invoiceDate), ewayBill: text(data.ewayBill), transporter: text(data.transporter), tracking: text(data.tracking), expectedOn: text(data.expectedOn), notes: text(data.notes, 500), lines }, await file('invoice'), false);
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'inward-cancel':
        await cancelInward(user.name, text(data.no));
        break;
      case 'daily': {
        const lines = Array.isArray(data.lines) ? data.lines.map((l) => ({ code: text((l as { code?: unknown })?.code), qty: whole((l as { qty?: unknown })?.qty) })) : [];
        const no = await dailyDispatch(user.name, { date: text(data.date), channel: text(data.channel), entity: text(data.entity), orders: whole(data.orders) || 0, note: text(data.note), lines });
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'orders-pull':
        return NextResponse.json({ data: await pullOrders(user.name) });
      case 'shiprocket-check': {
        if (!admin) return bad('Only an admin can check the Shiprocket connection.', 403);
        const to = istDayKey(new Date()), from = istDayKey(new Date(Date.now() - 10 * 86_400_000));
        return NextResponse.json({ data: await shiprocketCheck(from, to) });
      }
      case 'shiprocket-pickups': {
        const to = istDayKey(new Date()), from = istDayKey(new Date(Date.now() - 30 * 86_400_000));
        return NextResponse.json({ data: { list: await shiprocketPickups(from, to), ours: (await poolSettings()).pickups } });
      }
      case 'shiprocket-pickups-save': {
        if (!admin) return bad('Only an admin can choose the warehouse pickup address.', 403);
        const names = Array.isArray(data.names) ? [...new Set(data.names.map((x) => text(x, 120)).filter(Boolean))].slice(0, 10) : [];
        const before = (await poolSettings()).pickups;
        await prisma.companySettings.update({ where: { id: 'singleton' }, data: { wmsShiprocketPickups: names } });
        await createAuditLog(user.id, 'WMS_SHIPROCKET_PICKUPS', 'singleton', 'CompanySettings', { pickups: { before, after: names } });
        // Pull again at once: waiting orders from the other addresses are left out, and their stock is not touched.
        return NextResponse.json({ data: { names, pull: await pullOrders(user.name) } });
      }
      case 'sku-map': {
        const items = Array.isArray(data.items) ? data.items.map((l) => ({ code: text((l as { code?: unknown })?.code), per: whole((l as { per?: unknown })?.per) || 1 })) : [];
        await mapSku(user.name, text(data.sku), items);
        break;
      }
      case 'confirm-day':
        return NextResponse.json({ data: await confirmDay(user.name, text(data.date), text(data.channel), text(data.entity)) });
      case 'skip-drafts':
        await skipDrafts(user.name, Array.isArray(data.ids) ? data.ids.map((x) => text(x)) : []);
        break;
      case 'item-add':
        return NextResponse.json({ data: { ok: true, no: await addItem(user.name, itemInput(data), false) } });
      case 'item-edit':
        await editItem(user.name, text(data.code), { ...itemInput(data), active: data.active !== false });
        break;
      case 'move': {
        const no = await moveStock(user.name, text(data.code), text(data.from), text(data.to), whole(data.qty), text(data.note));
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'damage': {
        const no = await markDamaged(user.name, text(data.code), text(data.from), text(data.platform), whole(data.qty), text(data.note));
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'return': {
        const no = await recordReturn(user.name, text(data.code), text(data.platform), whole(data.qty), text(data.ref, 80), text(data.date), text(data.note));
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'inspect': {
        const outcome = text(data.outcome) as Parameters<typeof inspect>[1]['outcome'];
        const no = await inspect(user.name, { code: text(data.code), bin: binOf(data.bin), platform: text(data.platform), qty: whole(data.qty), outcome, to: text(data.to), note: text(data.note) });
        return NextResponse.json({ data: { ok: true, no } });
      }
      case 'undo': {
        const ref = text(data.ref, 40);
        await undoEntry(user.name, ref, text(data.reason));
        await createAuditLog(user.id, 'WMS_UNDO', ref, 'Warehouse', { entry: { before: ref, after: `undone: ${text(data.reason)}` } });
        break;
      }
      case 'split-d2c': {
        if (!admin) return bad('Only an admin can split D2C and CRED.', 403);
        const done = await splitD2C(user.name);
        // client logins that saw "D2C & CRED" now see both new locations
        const { clientId } = await poolSettings();
        const logins = clientId ? await prisma.clientUser.findMany({ where: { clientId, platforms: { has: OLD_D2C } }, select: { id: true, platforms: true } }) : [];
        for (const l of logins) await prisma.clientUser.update({ where: { id: l.id }, data: { platforms: [...new Set(l.platforms.flatMap((p) => (p === OLD_D2C ? ['D2C', 'CRED'] : [p])))] } });
        await createAuditLog(user.id, 'WMS_SPLIT_D2C', clientId ?? 'singleton', 'Client', { locations: { before: OLD_D2C, after: 'D2C, CRED' } });
        return NextResponse.json({ data: { ok: true, ...done, logins: logins.length } });
      }
      case 'reverse-daily':
        await reverseDaily(user.name, text(data.no));
        break;
      case 'poc': case 'login-add': case 'login-switch': case 'login-invite': {
        if (!(await mayManageLogins(user))) return bad('You cannot manage this client\'s logins. Ask an admin.', 403);
        const { clientId } = await poolSettings();
        if (!clientId) return bad('The warehouse database has not been set up yet.');
        if (data.action === 'login-add') {
          const name = text(data.name, 120), email = text(data.email).toLowerCase();
          if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('Enter a name and a valid email address.');
          const [staff, taken] = await Promise.all([prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } }), prisma.clientUser.findUnique({ where: { email }, select: { id: true } })]);
          if (staff) return bad('This email already belongs to a staff account, so it cannot be a client login.', 409);
          if (taken) return bad('This email already has a client login.', 409);
          const made = await prisma.clientUser.create({ data: { name, email, clientId, createdById: user.id } });
          await createAuditLog(user.id, 'CLIENT_LOGIN_CREATED', clientId, 'Client', { email: { before: null, after: email } });
          let inviteError: string | null = null;
          try { await sendClientInvite(made.id, req); } catch (e) { inviteError = (e as Error).message; }
          return NextResponse.json({ data: { ok: true, inviteError } });
        }
        const row = await prisma.clientUser.findFirst({ where: { id: text(data.id), clientId }, select: { id: true, email: true, isActive: true } });
        if (!row) return bad('Client login not found.', 404);
        if (data.action === 'login-switch') {
          await prisma.clientUser.update({ where: { id: row.id }, data: { isActive: data.on === true } });
          await createAuditLog(user.id, data.on === true ? 'CLIENT_LOGIN_ENABLED' : 'CLIENT_LOGIN_DISABLED', clientId, 'Client', { email: { before: null, after: row.email } });
        } else if (data.action === 'login-invite') {
          if (!row.isActive) return bad('Switch this login on before sending an invite.');
          try { await sendClientInvite(row.id, req); } catch (e) { return bad((e as Error).message, 502); }
          await createAuditLog(user.id, 'CLIENT_LOGIN_INVITED', clientId, 'Client', { email: { before: null, after: row.email } });
        } else {
          const book = await readBook();
          const known = book ? platformsOf(book) : [];
          const platforms = Array.isArray(data.platforms) ? [...new Set(data.platforms.map((p) => text(p)).filter((p) => known.includes(p)))] : [];
          await prisma.clientUser.update({ where: { id: row.id }, data: { platforms } });
          await createAuditLog(user.id, 'WMS_POC_PLATFORMS', clientId, 'Client', { [row.email]: { before: null, after: platforms.join(', ') || 'all' } });
        }
        break;
      }
      default:
        return bad('Unknown action.');
    }
    return NextResponse.json({ data: { ok: true } });
  } catch (e) { return fail(e); }
}

const itemInput = (d: Record<string, unknown>): ItemInput => ({ asin: text(d.asin, 20), fsn: text(d.fsn, 30), sellerSku: text(d.sellerSku, 60), ean: text(d.ean, 20), hsn: text(d.hsn, 10), name: text(d.name), brand: text(d.brand, 60), category: text(d.category, 60), mrp: text(String(d.mrp ?? ''), 12), unitsPerBox: text(String(d.unitsPerBox ?? ''), 6), reorder: text(String(d.reorder ?? ''), 8) });
