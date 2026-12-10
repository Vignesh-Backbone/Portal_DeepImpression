/** Who on the staff may open a client's page as that client sees it. No database here, so it can be tested on its own. */
/** May this staff member open the client view of this client? Admins: any client. Others: only one they are the account lead of. */
export function mayPreview(user: { id: string; role: string }, client: { accountLeadId: string | null } | null): boolean {
  if (user.role === 'ADMIN') return true;
  return !!client?.accountLeadId && client.accountLeadId === user.id;
}
