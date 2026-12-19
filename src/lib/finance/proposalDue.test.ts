import { describe, expect, it } from 'vitest';
import { proposalDueSince } from './proposalDue';

const at = '2026-12-10T06:00:00Z';
describe('a proposal still to be sent', () => {
  it('is due from the day of the meeting, once it has taken place', () => {
    const invite = { kind: 'MEETING', ref: 'sig:cal:1', text: 'Meeting invite "Backbone X Krispino" on 2026-12-16 with ravi@krispino.in', createdAt: at };
    expect(proposalDueSince({ stage: 'MEETING', stageChangedAt: at }, [invite], '2026-12-15')).toBeNull();
    expect(proposalDueSince({ stage: 'MEETING', stageChangedAt: at }, [invite], '2026-12-18')).toBe('2026-12-16');
    const minutes = { kind: 'MEETING', ref: 'sig:meeting:1', text: 'Minutes "MoM – Backbone X Krispino" of 2026-12-17 (a proposal is the next step)', createdAt: '2026-12-17T12:00:00Z' };
    expect(proposalDueSince({ stage: 'MEETING', stageChangedAt: at }, [invite, minutes], '2026-12-18')).toBe('2026-12-17');
  });
  it('a deal moved to Meeting by hand is due from that day', () => {
    expect(proposalDueSince({ stage: 'MEETING', stageChangedAt: at }, [], '2026-12-18')).toBe('2026-12-10');
  });
  it('earlier stages wait only when the minutes say a proposal is next; later ones never', () => {
    const said = { kind: 'NOTE', ref: null, text: 'Minutes "Intro call" of 2026-12-12 (a proposal is the next step)', createdAt: at };
    expect(proposalDueSince({ stage: 'CONTACTED', stageChangedAt: at }, [], '2026-12-18')).toBeNull();
    expect(proposalDueSince({ stage: 'CONTACTED', stageChangedAt: at }, [said], '2026-12-18')).toBe('2026-12-12');
    for (const stage of ['PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']) expect(proposalDueSince({ stage, stageChangedAt: at }, [said], '2026-12-18')).toBeNull();
  });
});
