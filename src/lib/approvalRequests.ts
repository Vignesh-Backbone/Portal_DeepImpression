/**
 * Client approval requests: a KAM sends a brand a one-time link to approve something, with the workings attached.
 * Server-side rules: email codes, phone numbers, which files may be attached. No database here.
 * The browser-safe part (states, limits) is in approvalRequestRules.ts and re-exported from here.
 */
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { sniffFile } from '@/lib/fileSafety';

export * from '@/lib/approvalRequestRules';

export const OTP_MINUTES = 10;
export const OTP_MAX_TRIES = 5;   // wrong codes allowed per code sent
export const OTP_MAX_SENDS = 6;   // codes per link, in all

export const approvalRequestUrl = (base: string, token: string) => `${base}/approve/r/${token}`;

/** A 6-digit code, never starting with 0 so it can't lose a digit in a spreadsheet or a WhatsApp preview. */
export const newOtp = (): string => String(randomInt(100000, 1000000));

const pepper = () => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || '';

/** The stored form of a code: tied to the request and the email it was sent to, so it can't be reused elsewhere. */
export const otpHash = (requestId: string, email: string, code: string): string =>
  createHash('sha256').update(`${requestId}:${email.toLowerCase()}:${code}:${pepper()}`).digest('hex');

export function otpMatches(stored: string | null, requestId: string, email: string, code: string): boolean {
  if (!stored || !/^\d{6}$/.test(code)) return false;
  const a = Buffer.from(stored, 'hex');
  const b = Buffer.from(otpHash(requestId, email, code), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export const isEmail = (v: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** A WhatsApp number as digits with a leading +, or null. Ten digits on their own are taken as an Indian mobile. */
export function normPhone(v: string | null | undefined): string | null {
  const raw = String(v ?? '').trim();
  if (!raw) return null;
  let d = raw.replace(/[^\d]/g, '');
  if (raw.startsWith('00')) d = d.slice(2);
  else if (!raw.startsWith('+') && d.length === 10) d = `91${d}`;
  else if (!raw.startsWith('+') && d.length === 11 && d.startsWith('0')) d = `91${d.slice(1)}`;
  return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
}

/** "priya@boat.com" → "pr***@boat.com", for showing where a code went. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return email;
  return `${user.slice(0, Math.min(2, user.length))}***@${domain}`;
}

const TYPES: Record<string, { kinds: (string | null)[]; ext: string[] }> = {
  'application/pdf': { kinds: ['pdf'], ext: ['pdf'] },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { kinds: ['zip'], ext: ['xlsx'] },
  'application/vnd.ms-excel': { kinds: ['ole'], ext: ['xls'] },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { kinds: ['zip'], ext: ['docx'] },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { kinds: ['zip'], ext: ['pptx'] },
  'text/csv': { kinds: [null], ext: ['csv'] },
  'image/jpeg': { kinds: ['jpeg'], ext: ['jpg', 'jpeg'] },
  'image/png': { kinds: ['png'], ext: ['png'] },
  'image/webp': { kinds: ['webp'], ext: ['webp'] },
};

/** The type to store a file as, judged by its name and its first bytes (never by what the browser says). Null = not allowed. */
export function attachmentType(name: string, buf: Uint8Array): string | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const kind = sniffFile(buf);
  for (const [mime, t] of Object.entries(TYPES)) {
    if (!t.ext.includes(ext) || !t.kinds.includes(kind)) continue;
    if (mime === 'text/csv' && buf.subarray(0, 4096).includes(0)) return null; // binary pretending to be CSV
    return mime;
  }
  return null;
}

