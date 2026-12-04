import bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';

export function generateStrongPassword(): string {
  const upper   = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower   = 'abcdefghjkmnpqrstuvwxyz';
  const numbers = '23456789';
  const symbols = '!@#$%^&*';
  const all     = upper + lower + numbers + symbols;

  // crypto.randomInt, not Math.random: these passwords protect real accounts, so they must not be predictable.
  const pick = (set: string) => set[randomInt(set.length)];
  const password = [pick(upper), pick(lower), pick(numbers), pick(symbols), ...Array.from({ length: 10 }, () => pick(all))];

  // Fisher-Yates shuffle with the same secure source
  for (let i = password.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [password[i], password[j]] = [password[j], password[i]];
  }
  return password.join('');
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function checkPasswordStrength(password: string): {
  score: number;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong' | 'Very Strong';
  color: string;
} {
  let score = 0;
  if (password.length >= 8)  score++;
  if (password.length >= 12) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'] as const;
  const colors = ['#DC2626', '#D97706', '#CA8A04', '#16A34A', '#0F9B8E'];
  const capped = Math.min(score, 4);
  return { score: capped, label: labels[capped], color: colors[capped] };
}
