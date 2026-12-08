/**
 * Who sees which finance records. Pure rules (no database), so they are easy to test.
 *
 *  - An admin sees everything.
 *  - Anyone else an admin has given access to sees only their own records, as if they had a separate, fresh copy.
 */
export type FinanceModule = 'sales' | 'finance';
export const FINANCE_MODULES: FinanceModule[] = ['sales', 'finance'];
export const MODULE_LABEL: Record<FinanceModule, string> = { sales: 'Sales Funnel', finance: 'Finance' };

export interface FinanceUser { id: string; isAdmin: boolean }

/** Keeps only the module names we know, once each. */
export function cleanModules(list: unknown): FinanceModule[] {
  if (!Array.isArray(list)) return [];
  return FINANCE_MODULES.filter((m) => list.includes(m));
}

/** Modules this file does not manage (such as "activity"), which a finance access change must leave in place. */
export function otherModules(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((m): m is string => typeof m === 'string' && !(FINANCE_MODULES as string[]).includes(m)) : [];
}

/** Finance (the company's books) is for admins only. Sales Funnel can also be given to a person by email. */
export const GRANTABLE: FinanceModule[] = ['sales'];

export const hasModule = (u: { role?: string; moduleAccess?: string[] | null }, m: FinanceModule) =>
  u.role === 'ADMIN' || (GRANTABLE.includes(m) && cleanModules(u.moduleAccess).includes(m));

/** Prisma filter for leads the person may see. */
export const leadScope = (u: FinanceUser) => (u.isAdmin ? {} : { OR: [{ createdById: u.id }, { ownerId: u.id }] });
/** Prisma filter for expenses and subscriptions the person may see. */
export const ownScope = (u: FinanceUser) => (u.isAdmin ? {} : { createdById: u.id });

export const canSeeLead = (u: FinanceUser, l: { createdById: string; ownerId?: string | null }) => u.isAdmin || l.createdById === u.id || l.ownerId === u.id;
export const canSeeOwn = (u: FinanceUser, r: { createdById: string }) => u.isAdmin || r.createdById === u.id;
