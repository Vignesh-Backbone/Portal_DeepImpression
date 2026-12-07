/** Draws agreement blocks as a Word file laid out like the masters: A4, Cambria 11 pt, justified. */
import {
  AlignmentType, BorderStyle, Document, Packer, PageBreak, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { listLabel, type Block } from './text';

const FONT = 'Cambria';
const SIZE = 22; // half-points → 11 pt
const CM = 567; // twips per cm
const border = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const borders = { top: border, bottom: border, left: border, right: border };


function runs(text: string, bold?: boolean) {
  return text.split('\n').map((line, i) => new TextRun({ text: line, bold, font: FONT, size: SIZE, break: i > 0 ? 1 : undefined }));
}

function para(text: string, o: { bold?: boolean; center?: boolean; indent?: number; hanging?: number; after?: number; keepNext?: boolean } = {}) {
  return new Paragraph({
    children: runs(text, o.bold),
    alignment: o.center ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
    spacing: { after: o.after ?? 160, line: 276 },
    indent: o.indent || o.hanging ? { left: o.indent ?? 0, hanging: o.hanging } : undefined,
    keepNext: o.keepNext,
  });
}

function table(b: Extract<Block, { t: 'table' }>) {
  const total = 9026; // A4 width minus 2.5 cm margins, in twips
  const cell = (text: string, w: number, head: boolean) => new TableCell({
    borders,
    width: { size: Math.round((total * w) / 100), type: WidthType.DXA },
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: runs(text, head), alignment: AlignmentType.CENTER, spacing: { after: 0 } })],
  });
  return new Table({
    width: { size: total, type: WidthType.DXA },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: b.head.map((h, i) => cell(h, b.widths[i], true)) }),
      ...b.rows.map((r) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, b.widths[i], false)) })),
    ],
  });
}

function signBlock(b: Extract<Block, { t: 'sign' }>) {
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const nb = { top: none, bottom: none, left: none, right: none };
  const col = (lines: string[]) => new TableCell({
    borders: nb, width: { size: 4513, type: WidthType.DXA },
    children: lines.map((l, i) => new Paragraph({ children: runs(l, i === 0), keepNext: true, spacing: { after: 60 } })),
  });
  return new Table({ width: { size: 9026, type: WidthType.DXA }, rows: [new TableRow({ cantSplit: true, children: [col(b.left), col(b.right)] })] });
}

export async function agreementDocx(blocks: Block[], title: string): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];
  for (const b of blocks) {
    if (b.t === 'title') children.push(para(b.text, { bold: true, center: true, after: 240 }));
    else if (b.t === 'h') children.push(para(b.text, { bold: true, keepNext: true, after: 120 }));
    else if (b.t === 'p') children.push(para(b.text, { bold: b.bold, center: b.center, indent: b.indent ? CM : undefined, keepNext: b.bold }));
    else if (b.t === 'list') b.items.forEach((it, i) => children.push(para(`${listLabel(b.style, i)}\t${it}`, { indent: CM, hanging: CM / 1.4, after: 100 })));
    else if (b.t === 'table') { children.push(table(b)); children.push(para('', { after: 120 })); }
    else if (b.t === 'sign') { children.push(signBlock(b)); children.push(para('', { after: 120 })); }
    else if (b.t === 'break') children.push(new Paragraph({ children: [new PageBreak()] }));
  }
  const doc = new Document({
    title,
    creator: 'Backbone portal',
    styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: Math.round(2.5 * CM), right: Math.round(2.5 * CM) } } },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}
