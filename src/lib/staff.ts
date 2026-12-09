/**
 * People who have a Desk login but are not staff (an adviser, an investor): admins switch on "Not an employee" in their
 * profile. They are left out of attendance, team time, leave settlement, payroll and the head-count.
 * Accounts saved before this field existed have no value at all, and a plain `not: true` does not match those in MongoDB,
 * so "unset" is checked for explicitly: they count as staff.
 */
export const STAFF = { OR: [{ nonEmployee: false }, { nonEmployee: null }, { nonEmployee: { isSet: false } }] };
