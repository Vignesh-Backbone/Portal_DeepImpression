/**
 * Who sees which finance records. Pure rules (no database), so they are easy to test.
 *
 *  - Sales Funnel: an admin sees everything; anyone else given access sees only their own records.
 *  - Finance: the owner and the people he has named see everything; nobody else gets in.
 */
import { isOwnerEmail } from '@/lib/owners';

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

/**
 * Finance (the company's books: bank, salaries, Tally) is for the owner and the people he names, nobody else.
 * Being an admin is not enough. Sales Funnel is for admins, and for anyone an admin gives it to.
 */
export const FINANCE_OWNER = 'vineethayyappan@backboneindia.com';
/** Any of the owners (src/lib/owners.ts): they always have Finance and decide who else gets it. */
export const isFinanceOwner = (email?: string | null) => isOwnerEmail(email);
export const GRANTABLE: FinanceModule[] = ['sales', 'finance'];

export const hasModule = (u: { role?: string; moduleAccess?: string[] | null; email?: string | null }, m: FinanceModule) =>
  m === 'finance'
    ? isFinanceOwner(u.email) || cleanModules(u.moduleAccess).includes('finance')
    : u.role === 'ADMIN' || cleanModules(u.moduleAccess).includes(m);

/** Prisma filter for leads the person may see. */
export const leadScope = (u: FinanceUser) => (u.isAdmin ? {} : { OR: [{ createdById: u.id }, { ownerId: u.id }] });
/** Prisma filter for expenses and subscriptions the person may see. */
export const ownScope = (u: FinanceUser) => (u.isAdmin ? {} : { createdById: u.id });

export const canSeeLead = (u: FinanceUser, l: { createdById: string; ownerId?: string | null }) => u.isAdmin || l.createdById === u.id || l.ownerId === u.id;
export const canSeeOwn = (u: FinanceUser, r: { createdById: string }) => u.isAdmin || r.createdById === u.id;

/**
 * Upload only: the person can bring the documents (bank statements, salary registers, the Tally Day Book) and sees
 * the files they uploaded themselves, but none of the Finance pages. Kept beside the modules in User.moduleAccess.
 */
export const FINANCE_UPLOAD = 'finance-upload';
export const canUploadFinance = (u: { role?: string; moduleAccess?: string[] | null; email?: string | null }) =>
  hasModule(u, 'finance') || (Array.isArray(u.moduleAccess) && u.moduleAccess.includes(FINANCE_UPLOAD));
