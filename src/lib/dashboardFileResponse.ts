const TYPES: Record<string, string> = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf' };

/** A dashboard's workbook sent as a download under its own name. */
export function fileResponse(f: { name: string; data: Buffer }): Response {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  return new Response(new Uint8Array(f.data), { headers: {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${f.name.replace(/["\\\r\n]/g, '')}"`,
    'Cache-Control': 'private, no-store',
  } });
}
