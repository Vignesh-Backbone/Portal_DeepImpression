import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

// Encrypts the password vault (AES-256-GCM).
//
// Two key sources, told apart by the label at the front of each stored value:
//   "v2"  encrypted with VAULT_KEY, a key used for nothing else. This is the setup to use.
//   "v1"  encrypted with a key derived from AUTH_SECRET (the older setup). Still readable, so nothing is lost.
// New values use v2 whenever VAULT_KEY is set. Changing or deleting VAULT_KEY makes the v2 values unreadable,
// so keep a copy of it somewhere safe (a password manager).

const legacySecret = () => process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
const dedicatedSecret = () => process.env.VAULT_KEY?.trim() || undefined;

export const vaultKeyIsDedicated = () => !!dedicatedSecret();

function keyFrom(appSecret: string | undefined): Buffer {
  if (!appSecret) throw new Error('The vault key is not set, so passwords cannot be stored or read securely.');
  return createHash('sha256').update(`password-vault:${appSecret}`).digest();
}

/** "v1.<iv>.<tag>.<ciphertext>" or "v2...." (all base64url). A fresh random IV every time. */
export function encryptSecret(plain: string, appSecret?: string): string {
  const version = appSecret ? 'v1' : dedicatedSecret() ? 'v2' : 'v1';
  const secret = appSecret ?? dedicatedSecret() ?? legacySecret();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [version, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
}

export function decryptSecret(stored: string, appSecret?: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if ((version !== 'v1' && version !== 'v2') || !iv || !tag || !data) throw new Error('Unreadable stored value.');
  const secret = appSecret ?? (version === 'v2' ? dedicatedSecret() : legacySecret());
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/** Which key a stored value needs, so a migration can find the ones still on the old key. */
export const storedVersion = (stored: string | null | undefined): 'v1' | 'v2' | null => {
  const v = stored?.split('.')[0];
  return v === 'v1' || v === 'v2' ? v : null;
};
