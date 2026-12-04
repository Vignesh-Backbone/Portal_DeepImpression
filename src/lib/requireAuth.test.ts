import { beforeEach, describe, expect, it, vi } from 'vitest';

// A signed-in cookie must stop working the moment the account is deactivated or removed.
const findUnique = vi.fn();
let sessionUser: { id: string; role: string; name?: string } | null = { id: 'u1', role: 'EMPLOYEE', name: 'Asha' };

vi.mock('@/lib/auth', () => ({ auth: async () => (sessionUser ? { user: sessionUser } : null) }));
vi.mock('next/headers', () => ({ headers: () => ({ get: () => null }), cookies: () => ({ get: () => undefined }) }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: (...a: unknown[]) => findUnique(...a), findFirst: vi.fn() } } }));

import { requireAuth } from './requireAuth';

describe('requireAuth with a sign-in cookie', () => {
  beforeEach(() => { findUnique.mockReset(); sessionUser = { id: 'u1', role: 'EMPLOYEE', name: 'Asha' }; });

  it('lets an active person through', async () => {
    findUnique.mockResolvedValue({ isActive: true, role: 'EMPLOYEE', name: 'Asha' });
    const r = await requireAuth();
    expect(r.error).toBeNull();
    expect(r.user?.id).toBe('u1');
  });

  it('uses the role in the database, so a demoted admin loses admin rights at once', async () => {
    sessionUser = { id: 'u1', role: 'ADMIN', name: 'Asha' }; // the old cookie still says ADMIN
    findUnique.mockResolvedValue({ isActive: true, role: 'EMPLOYEE', name: 'Asha' });
    const r = await requireAuth();
    expect(r.user?.role).toBe('EMPLOYEE');
  });

  it('refuses a deactivated person even though their cookie is still valid', async () => {
    findUnique.mockResolvedValue({ isActive: false });
    const r = await requireAuth();
    expect(r.user).toBeNull();
    expect(r.error?.status).toBe(401);
  });

  it('refuses a person who has been deleted', async () => {
    findUnique.mockResolvedValue(null);
    const r = await requireAuth();
    expect(r.error?.status).toBe(401);
  });

  it('refuses when nobody is signed in, without touching the database', async () => {
    sessionUser = null;
    const r = await requireAuth();
    expect(r.error?.status).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
