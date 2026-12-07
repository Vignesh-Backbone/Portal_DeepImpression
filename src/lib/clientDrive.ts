import { DRIVE_API, DriveError, driveCall, driveSetup, ensureFolder } from '@/lib/google/drive';

// One Google Drive folder per client, kept under "Backbone Dungeon / Clients". The portal makes the folders
// (the Drive connection can only see what it made itself) and shares the Clients folder with the team, so every
// client folder inside opens for them.

export const CLIENT_SUBFOLDERS = ['Creatives', 'Reports', 'Approvals', 'Slack uploads', 'Brand assets', 'Contracts & invoices'] as const;
// Kept as the old portal name on purpose: renaming it would make a new Drive folder and lose the existing ones.
const ROOT_NAME = 'Backbone Dungeon';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export { folderUrl } from '@/lib/clientDriveLinks';

/** Drive folder names cannot hold slashes, and very long ones are unreadable. */
export const folderNameFor = (clientName: string): string => (clientName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)) || 'Client';

const notConnected = () => new DriveError('Google Drive is not connected. An admin can press "Connect Google Drive" in Settings.', 0, 'not_configured');

/** The "Clients" folder (made on first use). */
export async function clientsRootId(): Promise<string> {
  const setup = await driveSetup();
  if (!setup) throw notConnected();
  const parent = setup.mode === 'oauth' ? await ensureFolder('root', ROOT_NAME) : (setup.folders.finance ?? setup.folders.payslips ?? setup.folders.backups);
  if (!parent) throw notConnected();
  return ensureFolder(parent, 'Clients');
}

/** The client's folder with its standard subfolders. Safe to call again: nothing is duplicated. */
export async function ensureClientFolder(clientName: string): Promise<string> {
  const root = await clientsRootId();
  const id = await ensureFolder(root, folderNameFor(clientName));
  await Promise.all(CLIENT_SUBFOLDERS.map((n) => ensureFolder(id, n)));
  return id;
}

export interface ClientFile {
  id: string; name: string; mimeType: string; modifiedTime: string | null; size: number | null;
  webViewLink: string | null; iconLink: string | null; thumbnailLink: string | null; folder: string;
}

/** The newest files in the client's folder and its subfolders (not the folders themselves). */
export async function listClientFiles(folderId: string, limit = 40): Promise<{ files: ClientFile[]; folders: { id: string; name: string }[] }> {
  const subs = await driveCall<{ files?: { id: string; name: string }[] }>(
    `${DRIVE_API}/files?q=${encodeURIComponent(`'${folderId}' in parents and trashed = false and mimeType = '${FOLDER_MIME}'`)}&fields=files(id,name)&pageSize=50&supportsAllDrives=true&includeItemsFromAllDrives=true`);
  const folders = subs.files ?? [];
  const names = new Map<string, string>([[folderId, 'Main folder'], ...folders.map((f) => [f.id, f.name] as [string, string])]);
  const parents = [...names.keys()].map((id) => `'${id}' in parents`).join(' or ');
  const r = await driveCall<{ files?: { id: string; name: string; mimeType: string; modifiedTime?: string; size?: string; webViewLink?: string; iconLink?: string; thumbnailLink?: string; parents?: string[] }[] }>(
    `${DRIVE_API}/files?q=${encodeURIComponent(`(${parents}) and trashed = false and mimeType != '${FOLDER_MIME}'`)}&orderBy=modifiedTime%20desc&pageSize=${limit}&fields=files(id,name,mimeType,modifiedTime,size,webViewLink,iconLink,thumbnailLink,parents)&supportsAllDrives=true&includeItemsFromAllDrives=true`);
  return {
    folders,
    files: (r.files ?? []).map((f) => ({
      id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime ?? null, size: f.size ? Number(f.size) : null,
      webViewLink: f.webViewLink ?? null, iconLink: f.iconLink ?? null, thumbnailLink: f.thumbnailLink ?? null,
      folder: names.get(f.parents?.[0] ?? '') ?? 'Main folder',
    })),
  };
}

/** Emails that already have access to a file or folder. */
async function emailsWithAccess(fileId: string): Promise<Set<string>> {
  const r = await driveCall<{ permissions?: { emailAddress?: string }[] }>(`${DRIVE_API}/files/${fileId}/permissions?fields=permissions(emailAddress)&pageSize=100&supportsAllDrives=true`);
  return new Set((r.permissions ?? []).map((p) => (p.emailAddress ?? '').toLowerCase()).filter(Boolean));
}

async function grant(fileId: string, email: string, role: 'reader' | 'writer'): Promise<void> {
  const send = (notify: boolean) => driveCall<unknown>(`${DRIVE_API}/files/${fileId}/permissions?supportsAllDrives=true&sendNotificationEmail=${notify}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'user', role, emailAddress: email }) });
  try { await send(false); }
  catch (e) { if (e instanceof DriveError && /notif/i.test(e.message)) await send(true); else throw e; } // not a Google account: Google must send its own invitation
}

export interface TeamAccessResult { added: number; already: number; failed: { email: string; reason: string }[] }

/** Gives each email access to the whole Clients folder (editors, so the team can add files). Anyone who already has it is skipped. */
export async function shareClientsWithTeam(emails: string[]): Promise<TeamAccessResult> {
  const root = await clientsRootId();
  const have = await emailsWithAccess(root);
  const want = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const result: TeamAccessResult = { added: 0, already: 0, failed: [] };
  const todo = want.filter((e) => (have.has(e) ? (result.already++, false) : true));
  for (let i = 0; i < todo.length; i += 4) {
    await Promise.all(todo.slice(i, i + 4).map(async (email) => {
      try { await grant(root, email, 'writer'); result.added++; }
      catch (e) { result.failed.push({ email, reason: e instanceof Error ? e.message.slice(0, 120) : 'failed' }); }
    }));
  }
  return result;
}
