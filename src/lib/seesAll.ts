/** People outside admin who see every brand and every person's tasks (Arun Das). No imports, so tests can use it. */
export const SEES_ALL_PEOPLE = new Set(['cbsdang7pee2e9bgyb6iohs97']);

/**
 * Who sees everyone's tasks, on the separate Team Tasks page (Vineeth, 16 Dec 2026: Vineeth, Arun, Anju and Waseem).
 * Their own Task Board then holds only their own tasks. This opens tasks only, not brands or anything else Arun sees.
 */
const TEAM_TASK_PEOPLE = new Set(['cmx9vaffz0000qt851pq2qa1v', 'cbsdang7pee2e9bgyb6iohs97', 'c493nlazeaubf233ra73l5a5o', 'ctyoulvxxqoct8mrrpau0zcu8']);
export const seesTeamTasks = (u: { id?: string | null; role?: string | null } | null | undefined) => !!u && (u.role === 'ADMIN' || (!!u.id && TEAM_TASK_PEOPLE.has(u.id)));
