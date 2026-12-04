import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { createBackup } from '@/lib/backup';

export const maxDuration = 60;

// Admin only: save a full backup of the database to Google Drive right now.
export async function POST() {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const r = await createBackup();
    await createAuditLog(user.id, 'BACKUP_CREATED', user.id, 'Backup', { Backup: { before: null, after: r.name } });
    return NextResponse.json({ data: r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
