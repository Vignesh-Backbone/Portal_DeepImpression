/** Draws an HR letter as a Word file on the Backbone letterhead (A4). */
import {
  AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, Packer, PageBreak, PageNumber, Paragraph, TabStopType, Table, TableCell, TableRow,
  TextRun, UnderlineType, VerticalAlign, WidthType,
} from 'docx';
import { COMPANY, ROMAN, richRuns, type LBlock, type Row } from './text';
import { LOGO_PNG_BASE64 } from './logo';
import type { LetterKind } from './types';

const NAVY = '2B236C', AMBER = 'FAA41B', GREY = '555555';
const WIDTH = 9026; // A4 less 2.54 cm margins, in twips
const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: none, bottom: none, left: none, right: none };
const line = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const boxed = { top: line, bottom: line, left: line, right: line };

/** The formats' own faces: Cambria for the offer letter, Times New Roman for the appointment letter and NDA. */
const FACE: Record<LetterKind, { font: string; size: number }> = {
  OFFER: { font: 'Cambria', size: 22 }, LOA: { font: 'Times New Roman', size: 23 }, NDA: { font: 'Times New Roman', size: 23 }, RELIEVING: { font: 'Calibri', size: 22 },
};

export async function letterDocx(blocks: LBlock[], kind: LetterKind, title: string): Promise<Buffer> {
  const { font, size } = FACE[kind];
  const runs = (text: string, o: { bold?: boolean; size?: number } = {}) => text.split('\n').flatMap((ln, i) =>
    (ln ? richRuns(ln) : [{ text: '', bold: false, underline: false }]).map((r, j) => new TextRun({
      text: r.text, bold: o.bold || r.bold, underline: r.underline ? { type: UnderlineType.SINGLE } : undefined, font, size: o.size ?? size, break: i > 0 && j === 0 ? 1 : undefined,
    })));
  const align = (a?: 'left' | 'center' | 'right') => (a === 'left' ? AlignmentType.LEFT : a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.JUSTIFIED);

  function table(rows: Row[]) {
    const w = [Math.round(WIDTH * 0.5), Math.round(WIDTH * 0.25), WIDTH - Math.round(WIDTH * 0.5) - Math.round(WIDTH * 0.25)];
    const cell = (text: string, width: number, span: number, r: Row, first: boolean) => new TableCell({
      borders: boxed, columnSpan: span, width: { size: width, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
      shading: r.band ? { fill: 'E8E6F3', color: 'auto', type: 'clear' } : undefined,
      margins: { top: 50, bottom: 50, left: 100, right: 100 },
      children: [new Paragraph({ children: runs(text, { bold: r.bold || r.band, size: r.small ? 18 : 20 }), alignment: r.band ? AlignmentType.CENTER : first || r.small ? AlignmentType.LEFT : AlignmentType.CENTER, spacing: { after: 0 } })],
    });
    return new Table({
      width: { size: WIDTH, type: WidthType.DXA }, columnWidths: w,
      rows: rows.map((r) => new TableRow({
        cantSplit: true,
        children: r.cells.length === 1 ? [cell(r.cells[0], WIDTH, 3, r, true)]
          : r.cells.length === 2 ? [cell(r.cells[0], w[0], 1, r, true), cell(r.cells[1], w[1] + w[2], 2, r, false)]
            : r.cells.map((c, i) => cell(c, w[i], 1, r, i === 0)),
      })),
    });
  }

  const children: (Paragraph | Table)[] = [];
  for (const b of blocks) {
    if (b.t === 'title') children.push(new Paragraph({ children: runs(b.text, { bold: true, size: size + 4 }), alignment: AlignmentType.CENTER, spacing: { before: 120, after: 240 } }));
    else if (b.t === 'p') children.push(new Paragraph({ children: runs(b.text), alignment: align(b.align), spacing: { after: b.tight ? 40 : 160, line: 276 } }));
    else if (b.t === 'split') children.push(new Paragraph({ children: [...runs(b.left, { bold: true }), new TextRun({ text: '\t', font, size }), ...runs(b.right, { bold: true })], tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }], spacing: { after: 160 } }));
    else if (b.t === 'h') children.push(new Paragraph({ children: runs(b.text, { bold: true }), keepNext: true, spacing: { before: 120, after: 100 } }));
    else if (b.t === 'list') b.items.forEach((it, i) => children.push(new Paragraph({
      children: [new TextRun({ text: `${b.style === 'bullet' ? '•' : `${ROMAN[i] ?? i + 1}.`}\t`, font, size }), ...runs(it)],
      alignment: AlignmentType.JUSTIFIED, indent: { left: 720, hanging: 400 }, spacing: { after: i === b.items.length - 1 ? 160 : 60, line: 276 },
    })));
    else if (b.t === 'table') children.push(table(b.rows));
    else if (b.t === 'gap') children.push(new Paragraph({ children: [], spacing: { after: 120 } }));
    else if (b.t === 'break') children.push(new Paragraph({ children: [new PageBreak()] }));
  }

  const head = (text: string, o: { bold?: boolean; size: number; color: string }) => new Paragraph({ children: [new TextRun({ text, bold: o.bold, size: o.size, color: o.color, font: 'Calibri' })], alignment: AlignmentType.RIGHT, spacing: { after: 0 } });
  const header = new Header({
    children: [
      new Table({
        width: { size: WIDTH, type: WidthType.DXA }, columnWidths: [1300, WIDTH - 1300],
        rows: [new TableRow({ children: [
          new TableCell({ borders: noBorders, width: { size: 1300, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
            children: [new Paragraph({ children: [new ImageRun({ type: 'png', data: Buffer.from(LOGO_PNG_BASE64, 'base64'), transformation: { width: 52, height: 52 } })], spacing: { after: 0 } })] }),
          new TableCell({ borders: noBorders, width: { size: WIDTH - 1300, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
            children: [head(COMPANY.full, { bold: true, size: 24, color: NAVY }), ...COMPANY.address.map((a) => head(a, { size: 16, color: GREY }))] }),
        ] })],
      }),
      new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: AMBER, space: 4 } }, spacing: { after: 200 } }),
    ],
  });
  const foot = (c: (TextRun | string)[]) => new TextRun({ children: c, size: 16, color: GREY, font: 'Calibri' });
  const footer = new Footer({
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [foot([`${COMPANY.caps}   |   Page `, PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES])] })],
  });

  const doc = new Document({
    title, creator: COMPANY.short,
    styles: { default: { document: { run: { font, size } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 2100, bottom: 1300, left: 1440, right: 1440, header: 500, footer: 500 } } },
      headers: { default: header }, footers: { default: footer }, children,
    }],
  });
  return Packer.toBuffer(doc);
}
