import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptToken, encryptToken } from '@/lib/meta/crypto';

// "Connect Google Drive": the admin signs in to Google once and the portal keeps a refresh token, encrypted with the
// app's own secret, together with the ids of the folders it made. Files then live in that person's own Drive and use
// their storage. (A service account has no storage of its own, so it cannot do this.)

export interface DriveFolders { payslips: string; backups: string; finance: string }
export interface DriveLink { refreshToken: string; email: string | null; folders: DriveFolders }

interface Stored { refreshTokenEnc: string; email: string | null; folders: DriveFolders; connectedAt: string }

const TTL = 60_000;
let cache: { at: number; link: DriveLink | null } | null = null;

export async function loadLink(): Promise<DriveLink | null> {
  if (cache && Date.now() - cache.at < TTL) return cache.link;
  try {
    const row = await prisma.companySettings.findUnique({ where: { id: 'singleton' }, select: { driveLink: true } });
    const s = row?.driveLink as Stored | null | undefined;
    const link = s?.refreshTokenEnc ? { refreshToken: decryptToken(s.refreshTokenEnc), email: s.email ?? null, folders: s.folders } : null;
    cache = { at: Date.now(), link };
    return link;
  } catch (e) {
    console.error('drive: could not read the saved Google Drive connection', (e as Error).message);
    return null; // not remembered, so the next call tries again
  }
}

export async function saveLink(link: DriveLink): Promise<void> {
  const value: Stored = { refreshTokenEnc: encryptToken(link.refreshToken), email: link.email, folders: link.folders, connectedAt: new Date().toISOString() };
  await prisma.companySettings.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', driveLink: value as unknown as Prisma.InputJsonValue },
    update: { driveLink: value as unknown as Prisma.InputJsonValue },
  });
  cache = null;
}

export async function clearLink(): Promise<void> {
  await prisma.companySettings.updateMany({ where: { id: 'singleton' }, data: { driveLink: null } });
  cache = null;
}

export const forgetCachedLink = () => { cache = null; };
