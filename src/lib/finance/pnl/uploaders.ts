/**
 * The weekly files and who brings them: the Tally Day Book and the bank statements are uploaded every
 * Monday by the people an admin ticked for it (User.finUploads). They get an upload box on their own
 * Desk and a Monday reminder; they never see the P&L itself.
 */
export type UploadKind = 'TALLY' | 'BANK';
export const UPLOAD_KINDS: UploadKind[] = ['TALLY', 'BANK'];
export const UPLOAD_LABEL: Record<UploadKind, string> = { TALLY: 'Tally Day Book', BANK: 'bank statements' };

export const kindsOf = (v: unknown): UploadKind[] =>
  Array.isArray(v) ? UPLOAD_KINDS.filter((k) => v.includes(k)) : [];

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** True when `key` (yyyy-MM-dd, India time) is a Monday. */
export const isMonday = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay() === 1;

/** The Monday reminder for one person. `through` = the last date the Desk already has for each kind. */
export function reminderFor(kinds: UploadKind[], through: Partial<Record<UploadKind, string | null>>): { title: string; body: string } | null {
  if (!kinds.length) return null;
  const names = kinds.map((k) => UPLOAD_LABEL[k]);
  const parts = kinds.map((k) => {
    const t = through[k];
    return `${k === 'TALLY' ? 'Tally Day Book' : 'Bank statements'}: ${t ? `the Desk has them up to ${day(t)}` : 'nothing uploaded yet'}.`;
  });
  return {
    title: `Monday upload: ${names.join(' and ')}`,
    body: `Please upload ${kinds.length > 1 ? 'both' : kinds[0] === 'TALLY' ? 'the Day Book' : 'the statements'} today, covering up to yesterday. ${parts.join(' ')}`,
  };
}
