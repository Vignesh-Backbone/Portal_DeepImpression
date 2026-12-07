import { viewableInline, type AttachedFile } from '@/lib/approvalRequests';

/**
 * An attached file as a response. PDFs and images may show in the browser; everything else downloads.
 * Strict headers so a file can never run as a page on the portal's address.
 */
export function fileResponse(body: Buffer, f: AttachedFile, forceDownload: boolean): Response {
  const inline = !forceDownload && viewableInline(f.mime);
  const name = f.name.replace(/["\\\r\n]/g, '_');
  // Chrome will not open its PDF viewer under a sandbox policy, so PDFs go without one (a PDF cannot run page script).
  const csp: Record<string, string> = f.mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox" };
  return new Response(new Uint8Array(body), {
    headers: {
      ...csp,
      'Content-Type': f.mime,
      'Content-Length': String(body.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
