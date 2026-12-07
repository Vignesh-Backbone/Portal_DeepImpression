/** Draws agreement blocks as a PDF (A4, serif, justified), matching the Word file. */
import React from 'react';
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { listLabel, type Block } from './text';

const s = StyleSheet.create({
  page: { paddingTop: 56, paddingBottom: 56, paddingHorizontal: 71, fontFamily: 'Times-Roman', fontSize: 11, lineHeight: 1.35 },
  title: { fontFamily: 'Times-Bold', textAlign: 'center', fontSize: 12, marginBottom: 12 },
  p: { textAlign: 'justify', marginBottom: 8 },
  bold: { fontFamily: 'Times-Bold' },
  h: { fontFamily: 'Times-Bold', marginTop: 4, marginBottom: 6 },
  li: { flexDirection: 'row', marginBottom: 5, paddingLeft: 14 },
  liLabel: { width: 22 },
  liText: { flex: 1, textAlign: 'justify' },
  table: { borderWidth: 0.75, borderColor: '#000', marginBottom: 10 },
  tr: { flexDirection: 'row' },
  td: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: '#000', padding: 4, textAlign: 'center', fontSize: 10 },
  sign: { flexDirection: 'row', marginTop: 10, marginBottom: 10 },
  signCol: { flex: 1 },
  footer: { position: 'absolute', bottom: 28, left: 71, right: 71, textAlign: 'center', fontSize: 9, lineHeight: 1, color: '#555' },
});

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, k) => {
        if (b.t === 'title') return <Text key={k} style={s.title}>{b.text}</Text>;
        if (b.t === 'h') return <Text key={k} style={s.h} minPresenceAhead={40}>{b.text}</Text>;
        if (b.t === 'p') return <Text key={k} style={[s.p, b.bold ? s.bold : {}, b.center ? { textAlign: 'center' } : {}, b.indent ? { paddingLeft: 28 } : {}]}>{b.text}</Text>;
        if (b.t === 'list') return (
          <View key={k}>
            {b.items.map((it, i) => (
              <View key={i} style={s.li} wrap={false}><Text style={s.liLabel}>{listLabel(b.style, i)}</Text><Text style={s.liText}>{it}</Text></View>
            ))}
          </View>
        );
        if (b.t === 'table') return (
          <View key={k} style={[s.table, { borderRightWidth: 0, borderBottomWidth: 0 }]}>
            {[b.head, ...b.rows].map((r, ri) => (
              <View key={ri} style={s.tr} wrap={false}>
                {r.map((v, ci) => <Text key={ci} style={[s.td, { width: `${b.widths[ci]}%` }, ri === 0 ? s.bold : {}]}>{v}</Text>)}
              </View>
            ))}
          </View>
        );
        if (b.t === 'sign') return (
          <View key={k} style={s.sign} wrap={false}>
            <View style={s.signCol}>{b.left.map((l, i) => <Text key={i} style={i === 0 ? s.bold : {}}>{l || ' '}</Text>)}</View>
            <View style={s.signCol}>{b.right.map((l, i) => <Text key={i} style={i === 0 ? s.bold : {}}>{l || ' '}</Text>)}</View>
          </View>
        );
        if (b.t === 'break') return <View key={k} break />;
        return null;
      })}
    </>
  );
}

export async function agreementPdf(blocks: Block[], title: string): Promise<Buffer> {
  return renderToBuffer(
    <Document title={title} author="BBONE Global Marketing Solutions Pvt Ltd">
      <Page size="A4" style={s.page}>
        <Blocks blocks={blocks} />
        <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>,
  );
}
