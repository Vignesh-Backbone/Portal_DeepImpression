import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ findMany: vi.fn(), updateMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { amazonAdAccount: db } }));
import { setAccountsHidden } from './accounts';

const acc = (id: string, isEnabled = false) => ({ id, name: 'Salpido', countryCode: 'US', isEnabled });

describe('hiding ad accounts', () => {
  beforeEach(() => { db.findMany.mockReset(); db.updateMany.mockReset(); });

  it('hides untracked accounts and brings them back', async () => {
    db.findMany.mockResolvedValue([acc('a'), acc('b')]);
    const r = await setAccountsHidden(['a', 'b'], true);
    expect(r.error).toBeUndefined();
    expect(r.changed.map((x) => x.id)).toEqual(['a', 'b']);
    expect(db.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a', 'b'] }, isEnabled: false }, data: { hiddenAt: expect.any(Date) } });
    await setAccountsHidden(['a', 'b'], false);
    expect(db.updateMany).toHaveBeenLastCalledWith({ where: { id: { in: ['a', 'b'] } }, data: { hiddenAt: null } });
  });

  it('refuses a tracked or unknown account and then hides nothing', async () => {
    db.findMany.mockResolvedValue([acc('a'), acc('b', true)]);
    expect((await setAccountsHidden(['a', 'b'], true)).error).toMatch(/tracked/i);
    expect((await setAccountsHidden(['a', 'b', 'zzz'], true)).error).toMatch(/not found/i);
    expect(db.updateMany).not.toHaveBeenCalled();
  });
});
