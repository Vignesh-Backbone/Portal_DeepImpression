/** Who on the staff may open a client's page as that client sees it. No database here, so it can be tested on its own. */
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';

/** The Operations leads who look after every brand: Arun Das and Anju Nair (asked for by Vineeth, 11 Dec 2026). */
export const OPS_TEAM = new Set(['cbsdang7pee2e9bgyb6iohs97', 'c493nlazeaubf233ra73l5a5o']);
const OPS_DEPARTMENT = /^(operations|ops)$/i;

type Staff = { id: string; role: string; department?: string | null };

/** Admins, Arun and Anju, and everyone in Operations: every client. */
export const seesEveryClient = (user: Staff) =>
  user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id) || OPS_TEAM.has(user.id) || OPS_DEPARTMENT.test((user.department ?? '').trim());

/** May this staff member open the client view of this client? Everyone in seesEveryClient; a KAM: the clients they lead. */
export function mayPreview(user: Staff, client: { accountLeadId: string | null } | null): boolean {
  if (seesEveryClient(user)) return true;
  return !!client?.accountLeadId && client.accountLeadId === user.id;
}
