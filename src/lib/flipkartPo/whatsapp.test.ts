/** Files from the WhatsApp group: what is taken, what is ignored, and that nothing reaches a PO by itself. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ create: vi.fn(), files: [] as Record<string, unknown>[], pos: [] as Record<string, unknown>[], saved: [] as string[], told: [] as unknown[], uploaded: [] as unknown[], changed: [] as unknown[] }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { beta = { messages: { create: h.create } }; } }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  poWaFile: {
    findFirst: async ({ where }: { where: { messageId: string } }) => h.files.find((f) => f.messageId === where.messageId) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => { const r = { id: `f${h.files.length}`, ...data }; h.files.push(r); return r; },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(h.files.find((f) => f.id === where.id)!, data),
  },
  flipkartPo: { findMany: async () => h.pos },
} }));
vi.mock('@/lib/retail/server', () => ({ json: (v: unknown) => v, arr: (v: unknown) => (Array.isArray(v) ? v : []) }));
vi.mock('@/lib/finance/store', () => ({ fyFolder: () => 'FY 2026-27', getStore: () => ({ ready: async () => ({ ok: true }), save: async (_f: string[], name: string) => { h.saved.push(name); return { id: `drive${h.saved.length}`, name }; } }) }));
vi.mock('./mail', () => ({ addUploadedPos: async (...a: unknown[]) => { h.uploaded.push(a); return { added: [{ id: 'new', poNo: 'NEWPO1', clientId: SKS, cancelledAt: null }], known: [] }; } }));
vi.mock('./server', () => ({
  PoError: class extends Error { constructor(m: string, public status = 400) { super(m); } },
  tell: async (...a: unknown[]) => { h.told.push(a); }, invoicesOf: (p: { invoices?: unknown[] }) => p.invoices ?? [],
  changePo: async (p: object, data: object, by: string, text: string) => { h.changed.push({ data, by, text }); return { ...p, ...data }; },
}));

import { acceptDoc, attachWaFile, fetchWaFile, matchPo, takeWaFile } from './whatsapp';

const SKS = 'c1bv0fxbb6shr72k1urzgchw9', GROUP = '120363431647670345@g.us';
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), PDF = Buffer.from('%PDF-1.7 test'), MP4 = Buffer.from('....ftypmp42....');
const says = (o: object) => h.create.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }] });
const blank = { kind: 'OTHER', po_number: null, invoice_number: null, invoice_date: null, invoice_value: null, units: null, grn_number: null, grn_date: null, grn_value: null };
const msg = (over: object = {}) => ({ messageId: 'wamid.ABC123', groupId: GROUP, sender: 'Ehtesham', caption: 'Today Blinkit Invoices', sentAt: new Date('2026-12-26T10:00:00Z'), fileName: 'IMG-1.jpg', data: JPG, ...over });

beforeEach(() => {
  h.create.mockReset(); h.files.length = 0; h.saved.length = 0; h.told.length = 0; h.uploaded.length = 0; h.changed.length = 0;
  h.pos = [{ id: 'p1', poNo: '8525210099483', clientId: SKS, cancelledAt: null }, { id: 'p2', poNo: '2883810070802', clientId: SKS, cancelledAt: null }, { id: 'x', poNo: '99999999', clientId: 'other', cancelledAt: null }];
  process.env.ANTHROPIC_API_KEY = 'test';
});

describe('acceptDoc', () => {
  it('keeps what is well formed and drops the rest', () => {
    const { kind, read } = acceptDoc({ ...blank, kind: 'INVOICE', po_number: ' 852521 0099483 ', invoice_number: 'SKS/ 123', invoice_date: '2026-12-25', invoice_value: 35450.4, units: 216, grn_date: '25/12/2026', grn_value: -5 });
    expect(kind).toBe('INVOICE');
    expect(read).toEqual({ poNo: '8525210099483', invoiceNo: 'SKS/ 123', invoiceDate: '2026-12-25', invoiceValue: 35450.4, units: 216, grnNo: null, grnDate: null, grnValue: null });
  });
  it('does not take words for a PO number, or an unknown kind', () => {
    expect(acceptDoc({ ...blank, kind: 'RECEIPT', po_number: 'not stated' })).toMatchObject({ kind: 'OTHER', read: { poNo: null } });
    expect(acceptDoc(null).kind).toBe('OTHER');
  });
});

describe('matchPo', () => {
  it('finds the PO by the number on the file, then by a number in the caption, only for this client', () => {
    expect(matchPo(h.pos as never[], SKS, '2883810070802', null)).toMatchObject({ id: 'p2' });
    expect(matchPo(h.pos as never[], SKS, null, 'POD for PO 8525210099483 pls check')).toMatchObject({ id: 'p1' });
    expect(matchPo(h.pos as never[], SKS, '99999999', 'PO 99999999')).toBeNull();
    expect(matchPo(h.pos as never[], SKS, null, 'Today Blinkit Invoices')).toBeNull();
  });
});

describe('takeWaFile', () => {
  it('ignores other groups and a message taken before', async () => {
    expect(await takeWaFile(msg({ groupId: '1203630000@g.us' }))).toEqual({ taken: false, why: 'not a PO group' });
    says({ ...blank, kind: 'INVOICE' });
    await takeWaFile(msg());
    expect(await takeWaFile(msg())).toEqual({ taken: false, why: 'already taken' });
    expect(h.files).toHaveLength(1);
  });
  it('keeps an invoice photo, reads it and lists it against its PO without touching the PO', async () => {
    says({ ...blank, kind: 'INVOICE', po_number: '8525210099483', invoice_number: 'INV-77', invoice_date: '2026-12-25', invoice_value: 35450.4 });
    expect(await takeWaFile(msg())).toMatchObject({ taken: true, kind: 'INVOICE', poNo: '8525210099483' });
    expect(h.files[0]).toMatchObject({ status: 'NEW', poId: 'p1', fileId: 'drive1', mime: 'image/jpeg', clientId: SKS, read: { invoiceNo: 'INV-77' } });
    expect(h.changed).toHaveLength(0);
    expect(h.told).toHaveLength(1);
    expect(h.told[0]).toEqual(expect.arrayContaining(['Invoice from WhatsApp for PO 8525210099483']));
  });
  it('a file that cannot be read is still kept, to be filled in by hand', async () => {
    h.create.mockRejectedValue(new Error('timeout'));
    expect(await takeWaFile(msg())).toMatchObject({ taken: true, kind: 'UNREAD', poNo: null });
    expect(h.files[0]).toMatchObject({ status: 'NEW', fileId: 'drive1', poId: null });
  });
  it('a photo that is no document is kept on Drive but not listed', async () => {
    says(blank);
    await takeWaFile(msg());
    expect(h.files[0]).toMatchObject({ kind: 'OTHER', status: 'DISMISSED' });
    expect(h.told).toHaveLength(0);
  });
  it('notes a file the listener did not pass on, and keeps nothing for a video', async () => {
    expect(await takeWaFile(msg({ data: null, noFile: 'The listener sent the message without its file.' }))).toMatchObject({ taken: true, kind: 'NO_FILE' });
    expect(h.files[0]).toMatchObject({ kind: 'NO_FILE', read: { why: 'The listener sent the message without its file.' } });
    expect(await takeWaFile(msg({ messageId: 'wamid.VIDEO', data: MP4 }))).toEqual({ taken: false, why: 'not a picture or a PDF' });
    expect(h.saved).toHaveLength(0);
    expect(h.create).not.toHaveBeenCalled();
  });
  it('a new purchase order PDF is added to be checked, like Upload PO', async () => {
    says({ ...blank, kind: 'PO', po_number: 'NEWPO1' });
    expect(await takeWaFile(msg({ data: PDF, fileName: 'PO.pdf' }))).toMatchObject({ taken: true, kind: 'PO', poNo: 'NEWPO1' });
    expect(h.uploaded).toHaveLength(1);
    expect(h.files[0]).toMatchObject({ status: 'DONE', poId: 'new' });
  });
});

describe('attachWaFile', () => {
  const file = { id: 'f0', fileId: 'drive1', fileName: 'inv.jpg', mime: 'image/jpeg', size: 8, clientId: SKS, sender: 'Ehtesham' };
  it('puts the file on the PO once and closes it', async () => {
    h.files.push({ ...file });
    const po = { id: 'p1', clientId: SKS, files: [], invoices: [{ id: 'i1' }] };
    const out = await attachWaFile(file as never, po as never, 'INVOICE', 'i1', true, 'Afaq') as unknown as { files: { fileId: string; inv: string; kind: string }[] };
    expect(out.files).toEqual([expect.objectContaining({ fileId: 'drive1', inv: 'i1', kind: 'INVOICE', by: 'Afaq' })]);
    expect(h.files[0]).toMatchObject({ status: 'DONE', poId: 'p1', doneByName: 'Afaq' });
    await attachWaFile(file as never, out as never, 'INVOICE', 'i1', true, 'Afaq');
    expect(h.changed).toHaveLength(1);
  });
  it('refuses another client’s PO and an invoice that is not on the PO', async () => {
    await expect(attachWaFile(file as never, { id: 'x', clientId: 'other', files: [], invoices: [] } as never, 'OTHER', null, true, 'Afaq')).rejects.toThrow('another client');
    await expect(attachWaFile(file as never, { id: 'p1', clientId: SKS, files: [], invoices: [] } as never, 'GRN_SLIP', 'nope', false, 'Afaq')).rejects.toThrow('not found');
  });
});

describe('fetchWaFile', () => {
  it('only ever calls the listener, on its files path', async () => {
    process.env.WAHA_URL = 'https://waha.example.test'; process.env.WAHA_API_KEY = 'k';
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (u: URL) => { calls.push(String(u)); return new Response(new Uint8Array([1, 2, 3])); });
    expect((await fetchWaFile('http://localhost:3000/api/files/default/abc.jpg')).length).toBe(3);
    expect(calls).toEqual(['https://waha.example.test/api/files/default/abc.jpg']);
    await expect(fetchWaFile('https://evil.example/steal')).rejects.toThrow('not a listener file');
    await expect(fetchWaFile('/api/sessions')).rejects.toThrow('not a listener file');
    delete process.env.WAHA_API_KEY;
    await expect(fetchWaFile('/api/files/a.jpg')).rejects.toThrow('not connected');
    vi.unstubAllGlobals();
  });
});
