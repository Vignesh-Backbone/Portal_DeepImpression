import { gunzipSync } from 'zlib';
import { AmazonApiError } from '../../api';

// A thin Selling Partner API client for the Reports API: one header carries the access token. Tokens are passed in;
// this file never reads the database or logs a header.

type FetchLike = typeof fetch;
export interface SpCall { endpoint: string; path: string; accessToken: string; method?: 'GET' | 'POST'; body?: unknown }

const REPORTS = '/reports/2021-06-30';

export async function spRequest<T>(call: SpCall, fetchImpl: FetchLike = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${call.endpoint}${call.path}`, {
      method: call.method ?? 'GET',
      headers: {
        'x-amz-access-token': call.accessToken, 'user-agent': 'BackboneDesk/1.0 (Language=TypeScript)', accept: 'application/json',
        ...(call.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
    });
  } catch (e) {
    throw new AmazonApiError(`Could not reach Amazon: ${(e as Error).message}`, 0);
  }
  const raw = await res.text();
  let json: unknown = null;
  try { json = raw ? JSON.parse(raw) : null; } catch { json = null; }
  if (!res.ok) {
    const first = ((json as { errors?: { code?: string; message?: string; details?: string }[] } | null)?.errors ?? [])[0];
    const msg = res.status === 429 ? 'Amazon is throttling requests (429).'
      : res.status === 403 ? `Amazon refused this report (403)${first?.message ? `: ${first.message}` : ''}. The account may not have this data, or the authorisation was withdrawn.`
      : first?.message || `Amazon answered ${res.status}.`;
    throw new AmazonApiError(msg.slice(0, 300), res.status, first?.code, first?.details);
  }
  return json as T;
}

export interface ReportStatus { reportId?: string; processingStatus?: string; reportDocumentId?: string; dataStartTime?: string; dataEndTime?: string }

export const createReport = (c: Omit<SpCall, 'path'>, body: unknown, f?: FetchLike) =>
  spRequest<{ reportId?: string }>({ ...c, path: `${REPORTS}/reports`, method: 'POST', body }, f);

export const getReport = (c: Omit<SpCall, 'path'>, reportId: string, f?: FetchLike) =>
  spRequest<ReportStatus>({ ...c, path: `${REPORTS}/reports/${encodeURIComponent(reportId)}` }, f);

/** Finished reports of one type, newest first, following Amazon's pages (at most 5). */
export async function listReports(c: Omit<SpCall, 'path'>, reportType: string, createdSince: string, f?: FetchLike): Promise<ReportStatus[]> {
  const out: ReportStatus[] = [];
  let query = `reportTypes=${reportType}&processingStatuses=DONE&pageSize=100&createdSince=${encodeURIComponent(createdSince)}`;
  for (let page = 0; page < 5; page++) {
    const r = await spRequest<{ reports?: ReportStatus[]; nextToken?: string }>({ ...c, path: `${REPORTS}/reports?${query}` }, f);
    out.push(...(r?.reports ?? []));
    if (!r?.nextToken) break;
    query = `nextToken=${encodeURIComponent(r.nextToken)}`;
  }
  return out;
}

/** Downloads a finished report as text. The link is pre-signed (no Amazon headers) and usually gzip-compressed. */
export async function downloadDocument(c: Omit<SpCall, 'path'>, documentId: string, f: FetchLike = fetch): Promise<string> {
  const doc = await spRequest<{ url?: string; compressionAlgorithm?: string }>({ ...c, path: `${REPORTS}/documents/${encodeURIComponent(documentId)}` }, f);
  if (!doc?.url) throw new AmazonApiError('Amazon did not return a download link.', 0);
  const r = await f(doc.url);
  if (!r.ok) throw new AmazonApiError(`Could not download the report (${r.status}).`, r.status);
  let buf = Buffer.from(await r.arrayBuffer());
  if (doc.compressionAlgorithm === 'GZIP' || (buf[0] === 0x1f && buf[1] === 0x8b)) buf = gunzipSync(buf);
  // flat files from some stores are Windows-1252, not UTF-8
  const charset = /charset=([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1]?.toLowerCase() ?? '';
  return buf.toString(/^(cp1252|windows-1252|iso-8859-1|latin1)$/.test(charset) ? 'latin1' : 'utf8');
}
