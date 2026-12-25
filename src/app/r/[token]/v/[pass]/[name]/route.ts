import { gzipSync } from 'zlib';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { fileOfVersion, readFile, reportSecret, viewPath } from '@/lib/clientReports/server';
import { expiredFile, unavailable } from '@/lib/clientReports/pages';
import { PRIVATE_HEADERS, SANDBOX_CSP, accessCookieName, accessOk, hashToken, linkState, mimeOf, readView, type FileKind } from '@/lib/clientReports/rules';

export const dynamic = 'force-dynamic';

// Sent as a stream: a file larger than Vercel's 4.5 MB limit for a whole answer still goes through.
const stream = (b: Buffer) => new Blob([new Uint8Array(b)]).stream();
export const maxDuration = 60;

/**
 * GET /r/<token>/v/<pass>/index.html and /r/<token>/v/<pass>/<workbook>.xlsx
 * The dashboard and its workbooks. <pass> is a stamp Desk signed for ONE version for a few minutes, so:
 *  - a stamp for one report can never open another report's page or files (the version in it decides what is served);
 *  - an old address stops working by itself; a browser that was let in a moment ago is quietly given a fresh one;
 *  - the page is sent sandboxed, so its scripts cannot reach Desk's cookies or act as anyone signed in to Desk.
 */
export async function GET(req: NextRequest, props: { params: Promise<{ token: string; pass: string; name: string }> }) {
  const { token, pass: raw, name } = await props.params;
  const pass = readView(raw, reportSecret());
  const isPage = name.toLowerCase() === 'index.html';
  if (!pass || pass.preview !== (token === 'preview')) return unavailable();

  const version = await prisma.clientReportVersion.findUnique({ where: { id: pass.versionId } });
  const report = version ? await prisma.clientReport.findUnique({ where: { id: version.reportId } }) : null;
  if (!version || !report || version.status !== 'DRAFT') return unavailable();

  if (pass.preview) {
    if (pass.expired) return expiredFile();
  } else {
    if (hashToken(token) !== report.tokenHash || linkState(report) !== 'LIVE') return unavailable();
    if (pass.expired || version.id !== report.currentVersionId) {
      const stillIn = accessOk(req.cookies.get(accessCookieName(report.id))?.value, report, reportSecret());
      if (stillIn) return new Response(null, { status: 302, headers: { ...PRIVATE_HEADERS, Location: viewPath(token, report.currentVersionId!, false, name) } });
      return isPage ? new Response(null, { status: 302, headers: { ...PRIVATE_HEADERS, Location: `/r/${token}` } }) : expiredFile();
    }
  }

  const file = await fileOfVersion(version.id, name);
  if (!file) return unavailable();
  let body: Buffer;
  try { body = await readFile(file); } catch (e) {
    console.error('client report file:', file.id, (e as Error).message);
    return unavailable(502);
  }

  if (file.kind !== 'html') {
    return new Response(stream(body), { headers: {
      ...PRIVATE_HEADERS, 'Content-Type': mimeOf(file.kind as FileKind),
      'Content-Disposition': `attachment; filename="${file.name.replace(/[^\x20-\x7e]+/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  }
  const headers: Record<string, string> = { ...PRIVATE_HEADERS, 'Content-Type': mimeOf('html'), 'Content-Security-Policy': SANDBOX_CSP };
  if (!/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) return new Response(stream(body), { headers });
  return new Response(stream(gzipSync(body)), { headers: { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } });
}
