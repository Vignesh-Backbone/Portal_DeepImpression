import { describe, expect, it } from 'vitest';
import { casesInMail, cleanBody, isPortalMail, statusOf } from './caseMail';

const clients = [{ id: 'jins', name: 'Jins Group (Jins · Nibit · Brandex)' }, { id: 'nibit', name: 'Nibit' }, { id: 'boat', name: 'Boat' }, { id: 'brita', name: 'Brita' }];

const INDIA = `HI Waseem Bhai
We have raised two tickets for damaged and incorrect products received to
brand.Ticket Id - 13576981972 , 13576932962 . Amazon rejected ticket
13576981972, citing "Claim Window Closed," while claim ID 13576932962 is
still showing as Work in Progress. Jins Digital Amazon Seller Central

Followed up on Case ID IN26111210094644801159 regarding the recall order.
Flipkart confirmed that a resolution will be provided as soon as possible. Jins
Digital Flipkart
Also sent a reminder through the portal for further updates against this
Case Ids-13348758182 & 13374941752.. Nibit -Cocoblu Amazon Vendor Central
1 Invoice - NIBITB26/27-0051 is Payment Over due ,raised a
ticket-13550027762
Nibit -E Trade Amazon Vendor Central
*Regards*
*Mohd Ehtesham*
+91 9718093629`;

const UAE = `10 Tax Invoices are currently not reflecting on the portal. We have raised
a support ticket (Ticket ID: TKT4IQBCIQ) regarding this issue and also mail
sent to Noon team Nibit Distribution Noon
 DSPT21462506079 , DSPT20606868063 & DSPT21311511135 ,PQV Claim have been
approved , Total AED 2856.56 payment released by Q-Tech Nibit Distribution
Amazon_Q-Tech
Followed up on the one disputes raised against PQV IDs - DSPT20711736415
It is underinvestigation Nibit Distribution Amazon_Q-Tech
1 Tax Invoices are not reflecting. We have raised a support ticket (Ticket ID: TKT4XGOMXP) regarding this issue Popular First Trading Noon`;

describe('casesInMail', () => {
  it('reads an India work summary: IDs, brand, platform and closed tickets', () => {
    const r = Object.fromEntries(casesInMail({ subject: 'Backbone – Work Summary for Nibit International & JINS Digital - India', body: INDIA }, clients).map((c) => [c.caseId, c]));
    expect(Object.keys(r).sort()).toEqual(['13348758182', '13374941752', '13550027762', '13576932962', '13576981972', 'IN26111210094644801159']);
    expect(r['13576981972']).toMatchObject({ clientId: 'jins', platform: 'Amazon India', status: 'CLOSED' });
    expect(r['13576932962'].status).toBeUndefined();
    expect(r['13576932962'].text.startsWith('Jins')).toBe(false);
    expect(r.IN26111210094644801159).toMatchObject({ clientId: 'jins', platform: 'Flipkart' });
    expect(r['13348758182']).toMatchObject({ clientId: 'jins', platform: 'Amazon Vendor India' });
    expect(r['13550027762']).toMatchObject({ clientId: 'jins', platform: 'Amazon Vendor India' });
  });
  it('reads a UAE summary: Noon tickets and Vendor Central disputes', () => {
    const r = Object.fromEntries(casesInMail({ subject: 'Work Summary for Boat & Salpido (UAE & KSA)', body: UAE }, clients).map((c) => [c.caseId, c]));
    expect(r.TKT4IQBCIQ).toMatchObject({ kind: 'ticket', clientId: 'nibit', platform: 'Noon UAE' });
    expect(r.DSPT21462506079).toMatchObject({ kind: 'dispute', clientId: 'nibit', platform: 'Amazon UAE', status: 'RESOLVED' });
    expect(r.DSPT20711736415.status).toBeUndefined();
    expect(r.TKT4XGOMXP).toMatchObject({ clientId: 'boat', platform: 'Noon KSA' });
  });
  it('reads a forwarded marketplace case mail by its subject', () => {
    const r = casesInMail({ subject: 'Fwd: [CASE 13503719192] I have not received my payment', body: 'Brita invoices are ready for payment.\nhttps://www.vendorcentral.in/gp/vendor/members/caselog/case-detail?caseId=13503719192' }, clients);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ caseId: '13503719192', clientId: 'brita', platform: 'Amazon Vendor India' });
  });
  it('ignores phone numbers, POs and quoted replies', () => {
    expect(casesInMail({ subject: 'Hello', body: 'Call +91 97180936290 or PO 2KUM4H1K\n> Case ID 13576981972\nOn Mon, 1 Dec 2026 at 10:00 Someone <a@b.c> wrote:\nCase ID 13576932962' }, clients)).toEqual([]);
  });
});

describe('helpers', () => {
  it('cleans and reads status', () => {
    expect(cleanBody('a\n*b*\n> c')).toBe('a b');
    expect(statusOf('Amazon rejected ticket 1, citing "Claim Window Closed,"')).toBe('CLOSED');
    expect(statusOf('PQV Claim have been approved')).toBe('RESOLVED');
    expect(statusOf('still showing as Work in Progress')).toBeUndefined();
    expect(statusOf('claim ID 1 is currently showing as Work in Progress; it will be approved soon')).toBeUndefined();
    expect(statusOf('Payment will be released once approved')).toBeUndefined();
    expect(isPortalMail('New case… Open in the portal You can choose which notifications come by email')).toBe(true);
    expect(isPortalMail('Hi Waseem Bhai')).toBe(false);
  });
});
