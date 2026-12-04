import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/requireAdmin';
import { createAuditLog } from '@/lib/audit';
import { dropDriveToken } from '@/lib/google/drive';
import { clearLink, loadLink } from '@/lib/google/driveLink';
import { revokeToken } from '@/lib/google/driveOAuth';

/** Admin only: forget the Google sign-in. Files already in Drive stay exactly where they are. */
export async function POST() {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const link = await loadLink();
  if (!link) return NextResponse.json({ data: { disconnected: false } });
  await revokeToken(link.refreshToken);
  await clearLink();
  dropDriveToken();
  await createAuditLog(user.id, 'DRIVE_DISCONNECTED', 'drive', 'GoogleDrive', { Account: { before: link.email ?? 'connected', after: null } });
  return NextResponse.json({ data: { disconnected: true } });
}
