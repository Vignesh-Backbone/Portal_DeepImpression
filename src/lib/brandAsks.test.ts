import { describe, expect, it } from 'vitest';
import { acceptBrandAsks, askTitle, cleanAsk, replyDue } from './brandAsks';
import { TALK_SYSTEM } from './taskTalk';
import { REPORT_MOVES } from './taskMail';

const at = new Date('2027-01-01T06:00:00Z');
const lines = [
  { at, name: 'Ravi (Fulva)', userId: null, team: false, text: 'Any update on the A+ content? We need it before the sale.' },
  { at, name: 'Keerthi', userId: 'u1', team: true, text: 'Please share the December stock report by tomorrow' },
  { at, name: 'Ravi (Fulva)', userId: null, team: false, text: 'Also please get the 500g pack listed on Flipkart this week' },
];
const ask = (over: Record<string, unknown>) => ({ kind: 'UPDATE', title: 'Update on the A+ content', sure: true, evidence: 'Any update on the A+ content?', ...over });

describe('what a brand asks', () => {
  it('keeps a question and a request the brand really wrote, and ties an update to its task', () => {
    const got = acceptBrandAsks({ brand_asks: [ask({ about_task: 't9' }), ask({ kind: 'REQUEST', title: 'List the 500g pack on Flipkart', evidence: 'please get the 500g pack listed on Flipkart this week' })] }, { lines, taskIds: ['t9'] });
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ kind: 'UPDATE', aboutTaskId: 't9', by: 'Ravi (Fulva)' });
    expect(got[1]).toMatchObject({ kind: 'REQUEST', aboutTaskId: null });
  });
  it('drops what the team said, what is not in the chat, an unsure answer and an unknown task', () => {
    expect(acceptBrandAsks({ brand_asks: [ask({ evidence: 'Please share the December stock report by tomorrow' })] }, { lines, taskIds: [] })).toEqual([]);
    expect(acceptBrandAsks({ brand_asks: [ask({ evidence: 'where is my shipment please' })] }, { lines, taskIds: [] })).toEqual([]);
    expect(acceptBrandAsks({ brand_asks: [ask({ sure: false })] }, { lines, taskIds: [] })).toEqual([]);
    expect(acceptBrandAsks({ brand_asks: [ask({ about_task: 'nope' })] }, { lines, taskIds: ['t9'] })[0].aboutTaskId).toBeNull();
    expect(acceptBrandAsks({}, { lines, taskIds: [] })).toEqual([]);
  });
  it('does not repeat work already made into a task for a named person, and stops at two', () => {
    expect(acceptBrandAsks({ brand_asks: [ask({ kind: 'REQUEST', title: 'List the pack', evidence: 'please get the 500g pack listed on Flipkart this week' })] },
      { lines, taskIds: [], takenEvidence: ['Also please get the 500g pack listed on Flipkart this week'] })).toEqual([]);
    const three = [ask({}), ask({ title: 'Sale date', evidence: 'We need it before the sale' }), ask({ kind: 'REQUEST', title: 'List the pack', evidence: '500g pack listed on Flipkart' })];
    expect(acceptBrandAsks({ brand_asks: three }, { lines, taskIds: [] })).toHaveLength(2);
  });
  it('names the task for the KAM and asks for a reply the same working day', () => {
    expect(askTitle('UPDATE', 'Fulva', 'Update on the A+ content')).toBe('Reply to Fulva: Update on the A+ content');
    expect(askTitle('REQUEST', 'Fulva', 'List the 500g pack')).toBe('Fulva asked: List the 500g pack');
    expect(replyDue(new Date('2027-01-01T05:00:00Z')).toISOString()).toBe('2027-01-01T12:30:00.000Z'); // 10:30 AM India: today 6 PM
    expect(replyDue(new Date('2027-01-01T14:00:00Z')).toISOString()).toBe('2027-01-02T12:30:00.000Z'); // 7:30 PM India: tomorrow
    expect(replyDue(new Date('2027-01-01T19:30:00Z')).toISOString()).toBe('2027-01-02T12:30:00.000Z'); // 1 AM India on the 2nd
  });
  it('takes 5 to 600 characters from the client login', () => {
    expect(cleanAsk('  When will the\n new A+ pages go live? ')).toBe('When will the new A+ pages go live?');
    expect(cleanAsk('hi')).toBeNull();
    expect(cleanAsk('x'.repeat(601))).toBeNull();
  });
  it('the chat reader is told about brand asks and can answer with them', () => {
    expect(TALK_SYSTEM).toContain('brand_asks');
    expect(Object.keys(REPORT_MOVES.input_schema.properties)).toContain('brand_asks');
  });
});
