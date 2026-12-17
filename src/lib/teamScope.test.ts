import { describe, expect, it } from 'vitest';
import { mailOutOfScope, ownerNotes, wrongNamesake } from './teamScope';
import { replyOwner } from './taskTalk';

describe('task owner scope', () => {
  it('ignores mails from, to or copied to marketing02@salpido.in', () => {
    expect(mailOutOfScope({ fromEmail: 'Marketing02@salpido.in', to: 'info@backboneindia.com', cc: '' })).toBe(true);
    expect(mailOutOfScope({ fromEmail: 'arun@backboneindia.com', to: 'x@y.com', cc: 'Adeeba <marketing02@salpido.in>' })).toBe(true);
    expect(mailOutOfScope({ fromEmail: 'ops@salpido.in', to: 'info@backboneindia.com', cc: '' })).toBe(false);
  });
  it('keeps Backbone Vignesh to warehouse, shipping and accounting work', () => {
    expect(wrongNamesake('Vignesh', 'Prepare Salpido E-Trade consignment for 21 Dec delivery')).toBe(false);
    expect(wrongNamesake('Vignesh', 'Share the GST invoice for the PO')).toBe(false);
    expect(wrongNamesake('Vignesh', 'Update Backbone site profile photos w/ latest edited images')).toBe(true);
    expect(wrongNamesake('Vignesh', 'Connect Meta ads to cloud + dashboard for Backbone')).toBe(true);
    expect(wrongNamesake('Arun Das', 'Update the website')).toBe(false);
  });
  it('tells the readers who Vignesh is', () => {
    expect(ownerNotes([{ name: 'Vignesh', email: 'v@backboneindia.com' }, { name: 'Arun Das', email: 'a@backboneindia.com' }])).toMatch(/Vignesh <v@backboneindia.com> handles only warehouse/);
    expect(ownerNotes([{ name: 'Arun Das', email: 'a@backboneindia.com' }])).toBe('');
  });
  it('does not give a brand mail about content to Vignesh because it greets "Vignesh"', () => {
    const team = [{ id: 'v', name: 'Vignesh', email: 'v@backboneindia.com' }, { id: 'k', name: 'Keerthi Narayanan', email: 'k@backboneindia.com' }] as never;
    expect(replyOwner({ to: 'info@backboneindia.com', body: 'Hi Vignesh, when will the reel script be posted?' }, team, 'k', 'info@backboneindia.com')).toBe('k');
    expect(replyOwner({ to: 'info@backboneindia.com', body: 'Hi Vignesh, please confirm the dispatch for tomorrow.' }, team, 'k', 'info@backboneindia.com')).toBe('v');
  });
});

describe('learning from owner corrections', () => {
  it('lists the team corrections for the readers', async () => {
    const { correctionLine, correctionNotes } = await import('./teamScope');
    const line = correctionLine('Update Backbone site profile photos', 'Backbone Internal', 'Vignesh', 'Vineeth T A');
    expect(line).toBe('- "Update Backbone site profile photos" (Backbone Internal): Desk gave it to Vignesh; the team moved it to Vineeth T A.');
    expect(correctionNotes([line])).toMatch(/Owner corrections the team made[\s\S]*moved it to Vineeth T A/);
    expect(correctionNotes([])).toBe('');
  });
});
