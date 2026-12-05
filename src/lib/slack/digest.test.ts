import { describe, expect, it } from 'vitest';
import { bucketTasks, buildDigest, istDay, type DigestTask } from './digest';

const task = (id: string, due: string | null, extra: Partial<DigestTask> = {}): DigestTask => ({
  humanId: id, title: `Task ${id}`, priority: 'P1', dueDate: due ? new Date(`${due}T12:00:00Z`) : null,
  assignee: { name: 'Asha' }, client: { name: 'Energyman' }, ...extra,
});
type AnyBlock = { type: string; text?: { text: string }; fields?: { text: string }[]; elements?: { text?: string; url?: string }[] };
const NL = String.fromCharCode(10);
const flat = (bs: unknown[]) => (bs as AnyBlock[]).map((b) => b.text?.text ?? b.fields?.map((f) => f.text).join(NL) ?? b.elements?.map((e) => e.text ?? '').join(' ') ?? '').join(NL);
const texts = (m: ReturnType<typeof buildDigest>) => [flat(m.blocks), ...m.attachments.map((a) => flat(a.blocks))].join(NL);
const allBlocks = (m: ReturnType<typeof buildDigest>) => [...(m.blocks as AnyBlock[]), ...m.attachments.flatMap((a) => a.blocks as AnyBlock[])];

// 20:00 UTC on 18 Oct is already 19 Oct in India (01:30 IST)
const NOW = new Date('2026-10-18T20:00:00Z');

describe('India calendar days', () => {
  it('counts the day in IST, not UTC', () => {
    expect(istDay(NOW)).toBe('2026-10-19');
    expect(istDay(new Date('2026-10-19T03:45:00Z'))).toBe('2026-10-19'); // 09:15 IST
  });
});

describe('bucketing', () => {
  const b = bucketTasks([
    task('A', '2026-10-17'), task('B', '2026-10-18'), task('C', '2026-10-19'), task('D', '2026-10-20'), task('E', '2026-10-22'), task('F', '2026-10-23'), task('G', null),
  ], NOW);
  it('splits overdue, today and the next 3 days at the IST boundary', () => {
    expect(b.overdue.map((t) => [t.humanId, t.daysLate])).toEqual([['A', 2], ['B', 1]]);
    expect(b.today.map((t) => t.humanId)).toEqual(['C']);
    expect(b.soon.map((t) => [t.humanId, t.daysAway])).toEqual([['D', 1], ['E', 3]]);
  });
  it('leaves later tasks out of the lists but still counts them as open', () => {
    expect(b.open).toBe(7);
    expect(b.noDate).toBe(1);
  });
  it('sorts the most late first, then by priority', () => {
    const r = bucketTasks([task('X', '2026-10-15', { priority: 'P2' }), task('Y', '2026-10-15', { priority: 'P0' }), task('Z', '2026-10-10')], NOW);
    expect(r.overdue.map((t) => t.humanId)).toEqual(['Z', 'Y', 'X']);
  });
  it('counts open tasks per owner, biggest first, with an Unassigned group', () => {
    const r = bucketTasks([task('1', null), task('2', null), task('3', null, { assignee: { name: 'Ravi' } }), task('4', null, { assignee: null })], NOW);
    expect(r.owners).toEqual([{ name: 'Asha', count: 2 }, { name: 'Ravi', count: 1 }, { name: 'Unassigned', count: 1 }]);
  });
});

describe('the message', () => {
  it('opens with a header, the date and a scoreboard of the four counts', () => {
    const m = buildDigest([task('DI-1', '2026-10-17'), task('DI-2', '2026-10-19'), task('DI-3', '2026-10-20'), task('DI-4', null)], NOW, 'https://desk.example.com');
    const blocks = m.blocks as AnyBlock[];
    expect(blocks[0]).toMatchObject({ type: 'header' });
    expect(blocks[1].elements?.[0].text).toMatch(/Monday,? 19 October/); // the comma depends on the ICU version
    expect(blocks[1].elements?.[0].text).toContain('4 open tasks');
    const fields = blocks.find((b) => b.fields)?.fields?.map((f) => f.text.replace(/\s+/g, ' ')) ?? [];
    expect(fields).toHaveLength(4);
    expect(fields.join('|')).toMatch(/Overdue\* 1.*Due today\* 1.*Next 3 days\* 1.*No due date\* 1/);
  });
  it('links to the task board only when it knows the portal address', () => {
    const withUrl = buildDigest([task('A', null)], NOW, 'https://desk.example.com').blocks as AnyBlock[];
    expect(withUrl.find((b) => b.type === 'actions')?.elements?.[0].url).toBe('https://desk.example.com/tasks');
    expect((buildDigest([task('A', null)], NOW, '').blocks as AnyBlock[]).some((b) => b.type === 'actions')).toBe(false);
  });
  it('puts overdue, due today and coming up in separate coloured sections', () => {
    const m = buildDigest([task('A', '2026-10-17'), task('B', '2026-10-19'), task('C', '2026-10-20')], NOW);
    expect(m.attachments.map((a) => a.color)).toEqual(['#E5484D', '#F5A524', '#3B82F6', '#8B8D98']);
    const t = texts(m);
    expect(t).toContain('2d late');
    expect(t).toContain('*tomorrow*');
  });
  it('groups tasks under each person and shows at most 4 with a +N more', () => {
    const many = Array.from({ length: 7 }, (_, i) => task(`T-${i}`, '2026-10-01'));
    const t = texts(buildDigest(many, NOW));
    expect(t).toContain('*Asha*  ·  7 overdue');
    expect(t.match(/`T-\d`/g)?.length).toBe(4);
    expect(t).toContain('_+3 more_');
  });
  it('drops a "[Client]" prefix that repeats the client, and flags critical tasks', () => {
    const t = texts(buildDigest([task('C-1', '2026-10-01', { title: '[Energyman] Home page', priority: 'P0' })], NOW));
    expect(t).toContain('Home page');
    expect(t).not.toContain('[Energyman]');
    expect(t).toContain(':fire:');
  });
  it('draws a workload chart in a code block', () => {
    const t = texts(buildDigest([task('1', null), task('2', null), task('3', null, { assignee: { name: 'Ravi' } })], NOW));
    expect(t).toMatch(/```[\s\S]*Asha\s+█+ 2[\s\S]*Ravi\s+█+ 1[\s\S]*```/);
  });
  it('says it is all clear when nothing is due soon', () => {
    const m = buildDigest([task('A', '2026-12-01')], NOW);
    expect(m.attachments.map((a) => a.color)).toContain('#30A46C');
    expect(texts(m)).toContain('Nothing overdue');
  });
  it('stays inside Slack limits even with long titles and many people', () => {
    const people = Array.from({ length: 30 }, (_, i) => task(`P-${i}`, '2026-10-01', { title: 'x'.repeat(400), client: { name: 'c'.repeat(80) }, assignee: { name: `Person ${i}` } }));
    const m = buildDigest([...people, ...people.map((p) => ({ ...p, humanId: `${p.humanId}b`, dueDate: new Date('2026-10-19T12:00:00Z') }))], NOW, 'https://desk.example.com');
    const blocks = allBlocks(m);
    expect(blocks.length).toBeLessThanOrEqual(50);
    for (const b of blocks) {
      if (b.type === 'section' && b.text) expect(b.text.text.length).toBeLessThanOrEqual(3000);
      if (b.type === 'header') expect(b.text!.text.length).toBeLessThanOrEqual(150);
      if (b.fields) { expect(b.fields.length).toBeLessThanOrEqual(10); for (const f of b.fields) expect(f.text.length).toBeLessThanOrEqual(2000); }
    }
    expect(texts(m)).toMatch(/\+ 20 more people/);
  });
  it('cannot be used to ping the channel', () => {
    const t = texts(buildDigest([task('S-1', '2026-10-01', { title: '<!channel> & <@U1> pay' })], NOW));
    expect(t).not.toContain('<!channel>');
    expect(t).toContain('&lt;!channel&gt;');
  });
  it('still says something when nothing is open', () => {
    const m = buildDigest([], NOW);
    expect(texts(m)).toContain('No open tasks');
    expect(m.attachments).toEqual([]);
  });
  it('has a plain-text summary for notifications', () => {
    expect(buildDigest([task('A', '2026-10-17'), task('B', '2026-10-19')], NOW).text).toBe('Daily task digest: 1 overdue, 1 due today, 0 in the next 3 days');
  });
});
