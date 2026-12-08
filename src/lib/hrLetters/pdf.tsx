/** Draws an HR letter as a PDF on the Backbone letterhead (A4), matching the Word file. */
import React from 'react';
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { COMPANY, ROMAN, richRuns, type LBlock, type Row } from './text';
import { LOGO_PNG_BASE64 } from './logo';
import type { LetterKind } from './types';

const NAVY = '#2B236C', AMBER = '#FAA41B', GREY = '#555555';
const LOGO = `data:image/png;base64,${LOGO_PNG_BASE64}`;
const SIDE = 72;

const s = StyleSheet.create({
  page: { paddingTop: 118, paddingBottom: 62, paddingHorizontal: SIDE, fontSize: 11, lineHeight: 1.35 },
  header: { position: 'absolute', top: 30, left: SIDE, right: SIDE, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: AMBER, paddingBottom: 8 },
  logo: { width: 46, height: 46 },
  headText: { flex: 1, alignItems: 'flex-end' },
  company: { fontFamily: 'Helvetica-Bold', fontSize: 12, color: NAVY, lineHeight: 1.2 },
  address: { fontFamily: 'Helvetica', fontSize: 8, color: GREY, lineHeight: 1.3 },
  footer: { position: 'absolute', top: 806, left: SIDE, right: SIDE, textAlign: 'center', fontFamily: 'Helvetica', fontSize: 8, lineHeight: 1, color: GREY },
  title: { textAlign: 'center', fontSize: 13, marginTop: 4, marginBottom: 12 },
  p: { marginBottom: 8 },
  h: { marginTop: 5, marginBottom: 5 },
  split: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  li: { flexDirection: 'row', marginBottom: 3, paddingLeft: 16 },
  liLabel: { width: 22 },
  liText: { flex: 1, textAlign: 'justify' },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: '#000', marginBottom: 6 },
  tr: { flexDirection: 'row' },
  td: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: '#000', paddingVertical: 3, paddingHorizontal: 5, fontSize: 10 },
});

/** The built-in PDF faces have no rupee sign, so the PDF writes "Rs." where the Word file has ₹. */
const safe = (t: string) => t.replace(/₹\s?/g, 'Rs. ');

export async function letterPdf(blocks: LBlock[], kind: LetterKind, title: string): Promise<Buffer> {
  const serif = kind !== 'RELIEVING';
  const regular = serif ? 'Times-Roman' : 'Helvetica', bold = serif ? 'Times-Bold' : 'Helvetica-Bold';
  const Rich = ({ text, allBold }: { text: string; allBold?: boolean }) => (
    <>{richRuns(safe(text)).map((r, i) => <Text key={i} style={{ fontFamily: allBold || r.bold ? bold : regular, textDecoration: r.underline ? 'underline' : 'none' }}>{r.text}</Text>)}</>
  );
  const cellText = (r: Row, text: string, width: string, first: boolean, key: number) => (
    <Text key={key} style={[s.td, { width, textAlign: r.band ? 'center' : first || r.small ? 'left' : 'center', fontSize: r.small ? 9 : 10, backgroundColor: r.band ? '#E8E6F3' : undefined, fontFamily: r.bold || r.band ? bold : regular }]}>{safe(text)}</Text>
  );
  return renderToBuffer(
    <Document title={title} author={COMPANY.short}>
      <Page size="A4" style={[s.page, { fontFamily: regular }]}>
        <View style={s.header} fixed>
          {/* eslint-disable-next-line jsx-a11y/alt-text */}
          <Image src={LOGO} style={s.logo} />
          <View style={s.headText}>
            <Text style={s.company}>{COMPANY.full}</Text>
            {COMPANY.address.map((a) => <Text key={a} style={s.address}>{a}</Text>)}
          </View>
        </View>
        <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `${COMPANY.caps}   |   Page ${pageNumber} of ${totalPages}`} />
        {blocks.map((b, k) => {
          if (b.t === 'title') return <Text key={k} style={[s.title, { fontFamily: bold }]}>{b.text}</Text>;
          if (b.t === 'p') return <Text key={k} style={[s.p, { textAlign: b.align ?? 'justify', marginBottom: b.tight ? 2 : 8 }]}><Rich text={b.text} /></Text>;
          if (b.t === 'split') return <View key={k} style={s.split}><Text><Rich text={b.left} allBold /></Text><Text><Rich text={b.right} allBold /></Text></View>;
          if (b.t === 'h') return <Text key={k} style={s.h} minPresenceAhead={40}><Rich text={b.text} allBold /></Text>;
          if (b.t === 'list') return (
            <View key={k} style={{ marginBottom: 5 }}>
              {b.items.map((it, i) => (
                <View key={i} style={s.li}><Text style={s.liLabel}>{b.style === 'bullet' ? '•' : `${ROMAN[i] ?? i + 1}.`}</Text><Text style={s.liText}><Rich text={it} /></Text></View>
              ))}
            </View>
          );
          if (b.t === 'table') return (
            <View key={k} style={s.table}>
              {b.rows.map((r, ri) => (
                <View key={ri} style={s.tr} wrap={false}>
                  {r.cells.length === 1 ? cellText(r, r.cells[0], '100%', true, 0)
                    : r.cells.length === 2 ? [cellText(r, r.cells[0], '50%', true, 0), cellText(r, r.cells[1], '50%', false, 1)]
                      : r.cells.map((c, ci) => cellText(r, c, ci === 0 ? '50%' : '25%', ci === 0, ci))}
                </View>
              ))}
            </View>
          );
          if (b.t === 'gap') return <View key={k} style={{ height: 10 }} />;
          if (b.t === 'break') return <View key={k} break />;
          return null;
        })}
      </Page>
    </Document>,
  );
}
