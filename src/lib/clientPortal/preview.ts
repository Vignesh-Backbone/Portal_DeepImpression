/** Who on the staff may open a client's page as that client sees it. No database here, so it can be tested on its own. */
import { SEES_ALL_PEOPLE } from '@/lib/seesAll';
/** May this staff member open the client view of this client? Admins and Arun: any client. KAMs: the ones they are the account lead of. */
export function mayPreview(user: { id: string; role: string }, client: { accountLeadId: string | null } | null): boolean {
  if (user.role === 'ADMIN' || SEES_ALL_PEOPLE.has(user.id)) return true;
  return !!client?.accountLeadId && client.accountLeadId === user.id;
}
