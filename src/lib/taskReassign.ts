/** Who decides "this task is not mine" requests: Arun Das (Vineeth, 10 Dec 2026), and admins. */
import { SEES_ALL_PEOPLE } from '@/lib/commandCentreAccess';

export const REASSIGN_APPROVERS = [...SEES_ALL_PEOPLE];
export const mayDecideReassign = (u: { id: string; role: string }) => u.role === 'ADMIN' || SEES_ALL_PEOPLE.has(u.id);
