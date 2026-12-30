/**
 * The owners of Backbone Desk. An owner has everything an admin has, always sees Finance and Agreements, and is the
 * only one who decides who else gets them. Vineeth first; Anju and Prejith added on his word, 30 Dec 2026.
 */
export const OWNER_EMAILS = ['vineethayyappan@backboneindia.com', 'anjunair@backboneindia.com', 'prejith@backboneindia.com'];

export const isOwnerEmail = (email?: string | null): boolean => !!email && OWNER_EMAILS.includes(email.trim().toLowerCase());
