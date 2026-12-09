/** Shared by the warehouse pool routes: reading a form with files, who a client POC is, and serving a stored document. */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { clientViewer, type ClientViewer } from '@/lib/clientPortal/access';
import { downloadFile } from '@/lib/google/drive';
import { parseFile, type Pool } from '@/lib/wms/pool';
import { PoolError, poolSettings } from '@/lib/wms/poolSheet';
import type { Upload } from '@/lib/wms/poolStore';

export const fail = (e: unknown) => {
  if (e instanceof PoolError) return NextResponse.json({ error: e.message }, { status: 400 });
  console.error('[wms pool]', e);
  return NextResponse.json({ error: e instanceof Error && /Google/.test(e.message) ? e.message : 'Something went wrong. Try again.' }, { status: 500 });
};

/** A form post: `payload` (JSON) plus files by field name. */
export async function readForm(req: NextRequest): Promise<{ data: Record<string, unknown>; file: (name: string) => Promise<Upload | null> }> {
  const form = await req.formData().catch(() => null);
  let data: Record<string, unknown> = {};
  try { const p = JSON.parse(String(form?.get('payload') ?? '{}')); if (p && typeof p === 'object') data = p; } catch { /* treated as empty */ }
  const file = async (name: string): Promise<Upload | null> => {
    const f = form?.get(name);
    if (!f || typeof f === 'string' || !f.size) return null;
    return { name: f.name.replace(/[\\/]/g, ' ').slice(0, 120) || name, type: f.type || 'application/octet-stream', body: Buffer.from(await f.arrayBuffer()) };
  };
  return { data, file };
}
export const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const whole = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : NaN; };

/** The client POC looking at the warehouse: only logins of the pool's client, limited to their platforms. */
export async function poolViewer(as?: string | null): Promise<{ viewer: ClientViewer; platforms: string[] } | { viewer: null; reason: 'signed-out' | 'forbidden' | 'no-client' | 'no-warehouse' }> {
  const { viewer, error } = await clientViewer(as);
  if (!viewer) return { viewer: null, reason: error ?? 'no-client' };
  const { clientId } = await poolSettings();
  if (!clientId || viewer.client.id !== clientId) return { viewer: null, reason: 'no-warehouse' };
  if (viewer.preview) return { viewer, platforms: [] };
  const me = await prisma.clientUser.findUnique({ where: { email: viewer.email }, select: { platforms: true, clientId: true } });
  if (!me || me.clientId !== clientId) return { viewer: null, reason: 'forbidden' };
  return { viewer, platforms: me.platforms };
}

/** Sends one stored document, but only if a shipment the viewer may see points to it. */
export async function serveDocument(pool: Pool, shipmentNo: string, kind: string): Promise<NextResponse> {
  const s = pool.shipments.find((x) => x.no === shipmentNo);
  const inward = kind === 'inward-invoice' ? pool.inwards.find((x) => x.no === shipmentNo) : undefined;
  const ref = inward ? parseFile(inward.file) : s && ['plan', 'invoice', 'eway', 'grn'].includes(kind) ? parseFile(s.files[kind as 'plan']) : null;
  if (!ref) return NextResponse.json({ error: 'That document was not found.' }, { status: 404 });
  try {
    const body = await downloadFile(ref.id);
    const ext = ref.name.toLowerCase().split('.').pop() ?? '';
    const type = ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', csv: 'text/csv', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel' } as Record<string, string>)[ext] ?? 'application/octet-stream';
    const inline = ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext);
    return new NextResponse(new Uint8Array(body), { headers: { 'Content-Type': type, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ref.name.replace(/[^\w. ()-]/g, '_')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch (e) { return fail(e); }
}
