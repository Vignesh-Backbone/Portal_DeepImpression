import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/requireAuth';
import { createAuditLog } from '@/lib/audit';
import { MARKET, buildPage, pageFileName, splitPage } from '@/lib/marketDashboard';
import { commandCentreAccount, forgetMarketPage, marketPagesOnDrive } from '@/lib/commandCentreDrive';
import { DriveError, driveSetup, ensureFolder, listFolder, shareWithEmail, updateFileContent, uploadFile } from '@/lib/google/drive';

export const maxDuration = 60;
const FOLDER = 'Client dashboard pages';

/**
 * The built page behind each brand's full dashboard (admins only). GET: which brands have one on Drive.
 * POST (form: slug, file): saves a brand's page to Drive, with its public feed address taken out, where the
 * Command Centre robot reads it. Replaces the brand's earlier page. Nothing is published anywhere else.
 */
export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN') return NextResponse.json({ error: 'Only an admin can see this.' }, { status: 403 });
  if (!commandCentreAccount()) return NextResponse.json({ error: 'The Command Centre is not connected to Google Drive yet.' }, { status: 503 });
  const saved = await marketPagesOnDrive();
  return NextResponse.json({ brands: Object.entries(MARKET).filter(([, m]) => !m.onlyFor || m.onlyFor.includes(user.id)).map(([slug, m]) => ({ slug, label: m.label, source: m.flipkart ? 'Flipkart reports on Drive' : m.blinkit ? 'Blinkit reports on Drive' : 'Daily files (engine)', automatic: !!m.layout, saved: saved[slug] ?? null })) });
}

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (user.role !== 'ADMIN' || user.viewingAs) return NextResponse.json({ error: 'Only an admin can save dashboard pages.' }, { status: 403 });
  const robot = commandCentreAccount();
  if (!robot) return NextResponse.json({ error: 'The Command Centre is not connected to Google Drive yet.' }, { status: 503 });
  const form = await req.formData().catch(() => null);
  const slug = String(form?.get('slug') ?? '');
  const file = form?.get('file');
  if (!Object.hasOwn(MARKET, slug) || (MARKET[slug].onlyFor && !MARKET[slug].onlyFor.includes(user.id))) return NextResponse.json({ error: 'Pick a brand.' }, { status: 400 });
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'Choose the page file (.html).' }, { status: 400 });
  if (file.size > 20 * 1024 * 1024) return NextResponse.json({ error: 'That file is too large for a dashboard page.' }, { status: 400 });
  const raw = await file.text();
  if (!splitPage(raw)) return NextResponse.json({ error: 'That is not a Marketplace Dashboard page (its built-in data was not found).' }, { status: 400 });
  // the page is kept as it will be sent: with the public feed address (and its key) taken out
  const clean = buildPage(raw, []);
  if (!clean) return NextResponse.json({ error: 'The page still names its public feed after cleaning, so it was not saved.' }, { status: 400 });

  try {
    const setup = await driveSetup();
    const parent = setup?.folders.backups ?? setup?.folders.payslips ?? setup?.folders.finance;
    if (!parent) return NextResponse.json({ error: 'Google Drive is not connected in Settings.' }, { status: 503 });
    const folder = await ensureFolder(parent, FOLDER);
    const name = pageFileName(slug), body = Buffer.from(clean, 'utf8');
    const had = (await listFolder(folder, name)).find((f) => f.name === name);
    const id = had ? (await updateFileContent(had.id, 'text/html', body)).id : (await uploadFile({ name, mimeType: 'text/html', body, folderId: folder, locked: false })).id;
    if (!had) await shareWithEmail(id, robot);
    forgetMarketPage(slug);
    await createAuditLog(user.id, 'MARKET_PAGE_SAVED', id, 'DrivePage', { page: { before: had ? 'replaced' : null, after: `${slug} (${Math.round(body.length / 1024)} KB)` } });
    return NextResponse.json({ ok: true, slug, replaced: !!had });
  } catch (e) {
    const msg = e instanceof DriveError ? e.message : 'Saving to Google Drive failed.';
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
