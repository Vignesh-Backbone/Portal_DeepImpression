/** Small helpers for reading Excel / CSV exports (Tally, bank statements, the plan workbook). No database here. */
import * as XLSX from 'xlsx';

export type Cell = string | number | boolean | null;
export type Rows = Cell[][];

/** Every sheet of a workbook as rows of plain cell values (dates stay Excel serial numbers). */
export function readSheets(buf: ArrayBuffer | Uint8Array): { name: string; rows: Rows }[] {
  const wb = XLSX.read(buf, { type: 'array', cellDates: false, raw: false });
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }),
  }));
}

/** Lower case, single spaces, no punctuation: "Vch No." → "vch no". */
export const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[\n\r]+/g, ' ').replace(/[^a-z0-9%₹ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A name for matching ledgers and clients: letters and digits only. */
export const key = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A number from a cell: 1,23,456.50 · (500) · "1,200.00 Cr" · "₹ 300" → number; blank or text → null. A trailing Dr is negative. */
export function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.trim();
  if (!s) return null;
  let sign = 1;
  if (/\bdr\.?$/i.test(s)) { sign = -1; s = s.replace(/\bdr\.?$/i, ''); }
  s = s.replace(/\bcr\.?$/i, '');
  if (/^\(.*\)$/.test(s.trim())) { sign = -sign; s = s.trim().slice(1, -1); }
  s = s.replace(/[₹,\s]|inr|rs\.?/gi, '');
  if (s.startsWith('-')) { sign = -sign; s = s.slice(1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return sign * Number(s);
}

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const year = (y: number) => (y < 100 ? 2000 + y : y);
const valid = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** A day ("yyyy-MM-dd") from an Excel serial or an Indian-style date: 01/04/26, 1-Apr-2026, 01 Apr 26, 2026-04-01. Day comes first. */
export function toDay(v: unknown): string | null {
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null; // not a plausible date serial (1954–2119)
    const p = XLSX.SSF.parse_date_code(v);
    return p ? valid(p.y, p.m, p.d) : null;
  }
  if (v instanceof Date) return valid(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})\b/);
  if (m) return valid(year(+m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-/. ]?([a-z]{3,9})[-/. ]?(\d{2,4})\b/);
  if (m && MON[m[2].slice(0, 3)]) return valid(year(+m[3]), MON[m[2].slice(0, 3)], +m[1]);
  return null;
}

/** A month ("yyyy-MM") from a plan column heading: "Apr-26", "April 2026", an Excel date. */
export function toMonth(v: unknown): string | null {
  if (typeof v === 'number') return toDay(v)?.slice(0, 7) ?? null;
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  const m = s.match(/^([a-z]{3,9})[\s\-'/.]*(\d{2}|\d{4})$/);
  if (m && MON[m[1].slice(0, 3)]) return `${year(+m[2])}-${pad(MON[m[1].slice(0, 3)])}`;
  return toDay(s)?.slice(0, 7) ?? null;
}

/** The first row (within the first `scan` rows) whose cells satisfy every test, and the column each test matched. */
export function findHeader(rows: Rows, tests: Record<string, (h: string) => boolean>, scan = 40): { row: number; col: Record<string, number> } | null {
  for (let r = 0; r < Math.min(rows.length, scan); r++) {
    const cells = (rows[r] ?? []).map(norm);
    const col: Record<string, number> = {};
    let ok = true;
    for (const [name, test] of Object.entries(tests)) {
      const i = cells.findIndex((c, j) => c && test(c) && !Object.values(col).includes(j));
      if (i < 0) { ok = false; break; }
      col[name] = i;
    }
    if (ok) return { row: r, col };
  }
  return null;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
