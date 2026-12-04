import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { BACKUP_PREFIX } from '@/lib/backup';
import { checkFolder, driveSetup, listFolder } from '@/lib/google/drive';
import { oauthClient } from '@/lib/google/driveOAuth';

// Admin only: is Google Drive connected, can it reach the folders, and when was the last backup?
async function folder(id: string | undefined) {
  if (!id) return { set: false as const };
  try { return { set: true as const, ...(await checkFolder(id)), error: null as string | null }; }
  catch (e) { return { set: true as const, id, name: null, canAddFiles: false, error: (e as Error).message }; }
}

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const setup = await driveSetup();
  const oauthReady = !!oauthClient();
  if (!setup) return NextResponse.json({ data: { configured: false, serviceAccount: null, oauthReady } });

  const f = setup.folders;
  const [payslips, backups, finance] = await Promise.all([folder(f.payslips), folder(f.backups ?? f.payslips), folder(f.finance)]);
  let lastBackup: { name: string; createdTime?: string } | null = null;
  const bf = f.backups ?? f.payslips;
  if (bf && backups.set && !backups.error) {
    try { const files = await listFolder(bf, BACKUP_PREFIX); lastBackup = files[0] ? { name: files[0].name, createdTime: files[0].createdTime } : null; } catch { /* shown as "none yet" */ }
  }
  return NextResponse.json({ data: { configured: true, mode: setup.mode, serviceAccount: setup.account, account: setup.account, oauthReady, payslips, backups, finance, lastBackup } });
}
