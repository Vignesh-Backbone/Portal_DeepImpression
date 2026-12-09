/**
 * People who have a Desk login but are not staff (an adviser, an investor): admins switch on "Not an employee" in their
 * profile. They are left out of attendance, team time, leave settlement, payroll and the head-count.
 * `{ not: true }` (and not `false`) so accounts saved before this field existed still count as staff.
 */
export const STAFF = { nonEmployee: { not: true } } as const;
