/** The mail scan with the mailbox, Claude and the database replaced: what is added, what is left, and what is tried again. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ create: vi.fn(), rows: [] as Record<string, unknown>[], state: {} as Record<string, unknown>, mails: {} as Record<string, { subject: string; body: string; files: string[] }>, told: [] as unknown[] }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { beta = { messages: { create: h.create } }; } }));
vi.mock('@/lib/prisma', () => ({ prisma: { flipkartPo: {
  findUnique: async ({ where }: { where: { poNo: string } }) => h.rows.find((r) => r.poNo === where.poNo) ?? null,
  create: async ({ data }: { data: Record<string, unknown> }) => { const r = { id: `id${h.rows.length}`, ...data }; h.rows.push(r); return r; },
} } }));
vi.mock('@/lib/retail/server', () => ({ json: (v: unknown) => v, istToday: () => '2026-12-23' }));
vi.mock('@/lib/google/gmail', () => ({
  loadCaseMail: async () => h.state, saveCaseMail: async (p: object) => { Object.assign(h.state, p); },
  listMessages: async () => ({ ids: Object.keys(h.mails), next: null }),
  getMessage: async (id: string) => ({ id, at: new Date('2026-12-21T20:00:00Z'), fromEmail: 'a@b.c', ...h.mails[id] }),
  getAttachments: async (id: string) => h.mails[id].files.map((name) => ({ name, data: Buffer.from('%PDF-1.4') })),
}));
vi.mock('./server', () => ({
  logLine: (by: string, text: string) => ({ by, text }), linkClient: async (b: string, picked?: string) => picked ?? `client of ${b}`, tell: async (...a: unknown[]) => { h.told.push(a); },
  savePoFile: async (_p: unknown, kind: string, name: string) => ({ kind, name, fileId: name }),
  PoError: class extends Error { constructor(m: string, public status = 400) { super(m); } },
}));
import { addUploadedPos, scanPoMail } from './mail';

const po = (n: string, x = {}) => ({ issued_by: 'FLIPKART', po_number: n, po_date: null, expiry_date: null, brand: 'B', delivery_location: null, total_value: 10, total_units: null, file_name: null, lines: [], ...x });
const answer = (...l: object[]) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ purchase_orders: l }) }] });

beforeEach(() => { h.create.mockReset(); h.rows.length = 0; h.told.length = 0; h.state = { refreshToken: 'x' }; h.mails = {}; vi.stubEnv('ANTHROPIC_API_KEY', 'x');  });

describe('scanPoMail', () => {
  it('adds a new PO to be checked, with its file, tells the team, and does not read the mail again', async () => {
    h.mails = { m1: { subject: 'Flipkart purchase order', body: '', files: ['PO.pdf'] }, m2: { subject: 'Flipkart lunch', body: '', files: [] } };
    h.create.mockResolvedValue(answer(po('FK1001'), po('BL1001', { issued_by: 'OTHER' })));
    expect(await scanPoMail()).toMatchObject({ read: 1, added: ['FK1001'], errors: [] });
    expect(h.rows).toHaveLength(1);
    // no date on the PO: the mail's day in India
    expect(h.rows[0]).toMatchObject({ poNo: 'FK1001', poDate: '2026-12-22', needsCheck: true, source: 'MAIL', clientId: 'client of B', files: [{ name: 'PO.pdf' }] });
    expect(h.told).toHaveLength(1);
    expect(h.create.mock.calls[0][0].messages[0].content[0].type).toBe('document');
    await scanPoMail();
    expect(h.create).toHaveBeenCalledTimes(1);
  });
  it('adds a Blinkit PO as Blinkit\'s, with the payment days its PO states, and Flipkart\'s with the usual 30', async () => {
    h.mails = { m1: { subject: 'Fw: PO_BCPL - Chennai C5', body: 'Download PO Attachment', files: ['8525210099483_20261221_060918.pdf', '8525210099483_20261221_060918.xlsx', '2883810070802_20261221_062618.pdf'] } };
    h.create.mockResolvedValue(answer(po('8525210099483', { issued_by: 'BLINKIT', payment_terms_days: 45 }), po('FK2002')));
    expect((await scanPoMail()).added).toEqual(['8525210099483', 'FK2002']);
    expect(h.rows[0]).toMatchObject({ platform: 'BLINKIT', paymentDays: 45, needsCheck: true, files: [{ name: '8525210099483_20261221_060918.pdf' }, { name: '8525210099483_20261221_060918.xlsx' }] });
    expect(h.rows[1]).toMatchObject({ platform: 'FLIPKART', paymentDays: 30, files: [] });
    expect((h.told[0] as string[])[1]).toBe('New Blinkit PO 8525210099483');
  });
  it('leaves a PO alone that the team already typed in', async () => {
    h.rows.push({ poNo: 'FK1001', brandName: 'typed' });
    h.mails = { m1: { subject: 'PO FK1001', body: '', files: [] } };
    h.create.mockResolvedValue(answer(po('fk 1001')));
    expect(await scanPoMail()).toMatchObject({ added: [], known: 1 });
    expect(h.rows).toEqual([{ poNo: 'FK1001', brandName: 'typed' }]);
  });
  it('reads a mail again next time when it could not be read', async () => {
    h.mails = { m1: { subject: 'PO FK1001', body: '', files: [] } };
    h.create.mockResolvedValueOnce({ stop_reason: 'refusal', content: [] }).mockResolvedValueOnce(answer(po('FK1001')));
    expect((await scanPoMail()).errors).toEqual(['PO FK1001']);
    expect((await scanPoMail()).added).toEqual(['FK1001']);
  });
});

describe('addUploadedPos', () => {
  const me = { id: 'u1', name: 'Afaq' }, pdf = (name: string) => ({ name, data: Buffer.from('%PDF-1.4') });
  it('adds the PO in an uploaded file to be checked, with the file, for the client whose page it was uploaded on', async () => {
    h.create.mockResolvedValue(answer(po('FK3003', { po_date: '2026-12-20' })));
    const r = await addUploadedPos([pdf('PO FK3003.pdf')], me, 'sks');
    expect(r.added.map((x) => x.poNo)).toEqual(['FK3003']);
    expect(h.rows[0]).toMatchObject({ poNo: 'FK3003', poDate: '2026-12-20', needsCheck: true, source: 'UPLOAD', clientId: 'sks', createdByName: 'Afaq', files: [{ name: 'PO FK3003.pdf' }] });
    expect(h.create.mock.calls[0][0].messages[0].content[0].type).toBe('document');
    // the uploader is not told about their own upload
    expect((h.told[0] as unknown[])[5]).toBe('u1');
  });
  it('finds the client from the brand when none was given, and uses today when the PO has no date', async () => {
    h.create.mockResolvedValue(answer(po('FK3004')));
    await addUploadedPos([pdf('a.pdf')], me);
    expect(h.rows[0]).toMatchObject({ clientId: 'client of B', poDate: '2026-12-23' });
  });
  it('leaves a PO alone that is already in the tracker, and says so', async () => {
    h.rows.push({ poNo: 'FK3003', brandName: 'typed' });
    h.create.mockResolvedValue(answer(po('FK3003'), po('FK3005')));
    const r = await addUploadedPos([pdf('a.pdf'), pdf('b.pdf')], me);
    expect(r.known).toEqual(['FK3003']);
    expect(r.added.map((x) => x.poNo)).toEqual(['FK3005']);
    expect(h.rows).toHaveLength(2);
  });
  it('says the file could not be read when Claude fails, and adds nothing', async () => {
    h.create.mockRejectedValue(new Error('timeout'));
    await expect(addUploadedPos([pdf('a.pdf')], me)).rejects.toMatchObject({ status: 502 });
    expect(h.rows).toHaveLength(0);
  });
  it('refuses when Claude is not connected', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    await expect(addUploadedPos([pdf('a.pdf')], me)).rejects.toMatchObject({ status: 503 });
  });
});
