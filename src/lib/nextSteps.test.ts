import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ meeting: null as Record<string, unknown> | null, tasks: [] as { momId: string }[] }));
vi.mock('@/lib/prisma', () => {
  const none = { findMany: async () => [] };
  return { prisma: {
    client: none, clientContact: none, lead: none,
    user: { findMany: async () => [{ id: 'v', name: 'Vineeth T A', email: 'v@x.in' }, { id: 'w', name: 'Mohd Waseem Ansari', email: 'w@x.in' }, { id: 'g', name: 'Vignesh', email: 'g@x.in' }] },
    task: { findMany: async () => db.tasks },
    meeting: {
      findUnique: async () => db.meeting, findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => (db.meeting = { id: 'm', ...data }),
      update: async ({ data }: { data: Record<string, unknown> }) => (db.meeting = { ...db.meeting, ...data }),
    },
  } };
});

import { ingestMeetings } from './meetingIngest';
import { nextSteps, stepOwner } from './meetings';
import { wrongNamesake } from './teamScope';

const INLINE = '## Topics\n\n  - Sam: not a step\n\n## Next Steps\n\n  - **Vineeth:** Reset the `x` login.\n  - **Sanmithra:** Change it.\n  - **Mohd Waseem:** Call [Sanmithra](https://f.v/1).\n\n## Other\n\n  - Vineeth: not a step';
const NESTED = '## Next Steps\n\n  - **Vineeth (Backbone):**\n      - Pitch to RK World: Amazon first.\n      - Send a proposal.\n  - **Krispino Team:**\n      - Review the proposal.\n  - Decide on pricing: A or B';
const staff = [{ name: 'Vineeth T A' }, { name: 'Mohd Waseem Ansari' }, { name: 'Mohd Ehtesham' }, { name: 'Arun Das' }];
const who = (o: string | null, guests: string | null = null) => stepOwner(o, staff, guests)?.name ?? null;

describe('next steps in a Fathom summary', () => {
  it('reads "Name: step" lines of that section only', () => {
    expect(nextSteps(INLINE)).toEqual([{ text: 'Reset the x login.', owner: 'Vineeth' }, { text: 'Change it.', owner: 'Sanmithra' }, { text: 'Call Sanmithra.', owner: 'Mohd Waseem' }]);
  });
  it('reads steps listed under a name', () => {
    expect(nextSteps(NESTED)).toEqual([
      { text: 'Pitch to RK World: Amazon first.', owner: 'Vineeth (Backbone)' }, { text: 'Send a proposal.', owner: 'Vineeth (Backbone)' },
      { text: 'Review the proposal.', owner: 'Krispino Team' }, { text: 'Decide on pricing: A or B', owner: null },
    ]);
  });
  it('finds nothing without the section', () => { expect(nextSteps('## Topics\n- a')).toEqual([]); expect(nextSteps(null)).toEqual([]); });
  it('names a team member only when it is certain', () => {
    expect(['Vineeth (Backbone)', 'Vineeth Ayyappan', 'Mohd Waseem', 'Waseem', 'Ehtesham'].map((o) => who(o))).toEqual(['Vineeth T A', 'Vineeth T A', 'Mohd Waseem Ansari', 'Mohd Waseem Ansari', 'Mohd Ehtesham']);
    expect(['Krispino Team', 'Both', 'Mohd', 'Ansari', 'Arun (Krispino)', 'Arun Kumar', null].map((o) => who(o))).toEqual(Array(7).fill(null));
    expect(who('Arun', 'Arun Kumar, Ravi')).toBeNull();
  });
  it("knows Deep Impression's Vignesh by the meeting", () => {
    expect(wrongNamesake('Vignesh', 'Zoho inventory module', 'Rayler x DI x BB')).toBe(true);
    expect(wrongNamesake('Vignesh', 'Check the inventory', 'Double Horse stock')).toBe(false);
  });
});

describe('saving a Fathom meeting', () => {
  beforeEach(() => { db.meeting = null; db.tasks = []; });
  const m = { source: 'FATHOM' as const, sourceId: '7', title: 'Call', guestEmails: [], summary: INLINE, items: [] };
  const tasks = async (x: Parameters<typeof ingestMeetings>[0][number]) => (await ingestMeetings([x], 'v'))[0].tasksToMake.map((t) => [t.momId, t.assigneeId]);

  it('makes tasks for named team members, once', async () => {
    expect(await tasks(m)).toEqual([['fathom:7:s1', 'v'], ['fathom:7:s3', 'w']]);
    db.tasks = [{ momId: 'fathom:7:s1' }, { momId: 'fathom:7:s3' }];
    expect(await tasks(m)).toEqual([]);
    expect(await tasks({ ...m, items: [{ text: 'Reset login', owner: 'Vineeth' }] })).toEqual([]);
    expect((db.meeting!.items as unknown[]).length).toBe(3);
  });
  it("uses Fathom's own points when it sends them, and keeps them", async () => {
    expect(await tasks({ ...m, items: [{ text: 'Reset login', owner: 'Vineeth' }] })).toEqual([['fathom:7:1', 'v']]);
    await tasks(m);
    expect(db.meeting!.items).toEqual([{ text: 'Reset login', owner: 'Vineeth', momId: 'fathom:7:1' }]);
  });
  it("gives Deep Impression's Vignesh no task", async () => {
    expect(await tasks({ ...m, title: 'Rayler x DI x BB', summary: '## Next Steps\n- Vignesh: Check the inventory module' })).toEqual([]);
  });
  it('leaves Wispr meetings alone', async () => { await tasks({ ...m, source: 'WISPR' }); expect(db.meeting!.items).toEqual([]); });
});
