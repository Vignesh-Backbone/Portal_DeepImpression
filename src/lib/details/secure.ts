import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

// Encrypts the sensitive HR fields (bank account, PAN, Aadhaar, UAN) before they are stored (AES-256-GCM).
//
// Two key sources, told apart by the label at the front of each stored value:
//   "v2"  encrypted with DETAILS_KEY, a key used for nothing else. This is the setup to use.
//   "v1"  encrypted with a key derived from AUTH_SECRET (the older setup). Still readable, so nothing is lost.
// New values use v2 whenever DETAILS_KEY is set. Changing or deleting DETAILS_KEY makes v2 values unreadable,
// so keep a copy of it somewhere safe (a password manager).

const legacySecret = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
const dedicatedSecret = () => process.env.DETAILS_KEY?.trim() || undefined;

function keyFrom(appSecret: string | undefined): Buffer {
  if (!appSecret) throw new Error('The encryption key is not set, so employee details cannot be stored securely.');
  return createHash('sha256').update(`employee-details:${appSecret}`).digest();
}

/** "v1.<iv>.<tag>.<ciphertext>" or "v2...." (all base64url). */
export function encryptField(plain: string, appSecret?: string): string {
  const version = appSecret ? 'v1' : dedicatedSecret() ? 'v2' : 'v1';
  const secret = appSecret ?? dedicatedSecret() ?? legacySecret();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [version, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
}

export function decryptField(stored: string, appSecret?: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if ((version !== 'v1' && version !== 'v2') || !iv || !tag || !data) throw new Error('Unreadable stored value.');
  const secret = appSecret ?? (version === 'v2' ? dedicatedSecret() : legacySecret());
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

export const last4 = (value: string): string => value.slice(-4);

/** What the screens show instead of the real number: "XXXXXX1234". */
export function maskedFrom(last: string | null | undefined, length: number): string | null {
  if (!last) return null;
  return 'X'.repeat(Math.max(length - last.length, 0)) + last;
}
