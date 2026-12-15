/**
 * Who each kind of Dashboard alert is for (Vineeth, 15 Dec 2026): brand alerts go to Arun, ads to Anju, finance and
 * operations to Waseem; Vineeth sees only Backbone's own money and the proposals. KAMs keep their own brands' alerts.
 * No imports, so tests can use it.
 */
export type AlertRole = 'OWNER' | 'BRAND' | 'ADS' | 'OPS';

const ROLES: Record<string, AlertRole> = {
  cmx9vaffz0000qt851pq2qa1v: 'OWNER', // Vineeth
  cbsdang7pee2e9bgyb6iohs97: 'BRAND', // Arun Das
  c493nlazeaubf233ra73l5a5o: 'ADS',   // Anju Nair
  ctyoulvxxqoct8mrrpau0zcu8: 'OPS',   // Mohd Waseem Ansari
};
export const alertRole = (userId: string): AlertRole | null => ROLES[userId] ?? null;

/** The brand alerts each role sees (areas of the brand signals). Stock is both a brand and an operations matter. */
export const ROLE_AREAS: Record<AlertRole, readonly string[]> = {
  OWNER: [],
  BRAND: ['stock', 'plan', 'sales'],
  ADS:   ['wallet', 'ads'],
  OPS:   ['stock'],
};
