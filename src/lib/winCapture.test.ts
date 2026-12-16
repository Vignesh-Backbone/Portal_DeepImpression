import { describe, expect, it } from 'vitest';
import { acceptWins, amountShown, amountsIn, jobFor, sameAmount } from './winCapture';

const text = "November month Cocoblu CCOGS working Hi Navas, I am Sharing the Cocoblu November CCOGS working below. My calculation totals ₹*3,89,344*, whereas Cocoblu's working shows ₹*4,08,059*, with a difference of ₹*18,715*. Could you please check";
const ctx = { team: [{ id: 'k', email: 'keerthin@backboneindia.com' }], brands: ['Salpido', 'Nibit'], text };
const win = { title: "Corrected Cocoblu's November Contra COGS", kind: 'MONEY_SAVED', amount: 18715, currency: 'INR', how: 'Their working less ours', brand: 'salpido', done_by: 'Keerthin@backboneindia.com', confirmed: false, sure: true, evidence: "Cocoblu's working shows ₹4,08,059, with a difference of ₹18,715" };
const take = (w: object) => acceptWins({ wins: [{ ...win, ...w }] }, ctx);

describe('wins found in mails', () => {
  it('takes the Salpido saving', () => {
    expect(take({})).toEqual([expect.objectContaining({ amount: 18715, brand: 'Salpido', doneById: 'k', confirmed: false, kind: 'MONEY_SAVED' })]);
  });
  it('drops what is unsure, not in the text, or for a brand Desk does not know', () => {
    for (const w of [{ sure: false }, { amount: 25000 }, { amount: 0 }, { amount: 'x' }, { evidence: 'We saved 18,715 for you' }, { brand: 'Nokia' }, { currency: 'EUR' }, { kind: 'OTHER' }, { how: '' }]) expect(take(w), JSON.stringify(w)).toEqual([]);
    expect(acceptWins(null, ctx)).toEqual([]); expect(acceptWins({ moves: [] }, ctx)).toEqual([]);
  });
  it('keeps the win when the brand or the person is not named', () => {
    expect(take({ brand: '', done_by: '' })[0]).toMatchObject({ brand: null, doneById: null });
  });
  it('reads amounts as people write them', () => {
    expect(amountsIn('AED 901.00, 1.2 lakh, 18k and ₹3,89,344')).toEqual([901, 120000, 18000, 389344]);
    expect(amountShown(18715, 'a', 'from 4,08,059 to 3,89,344')).toBe(true); expect(amountShown(18715, 'a', 'from 4,08,059')).toBe(false);
  });
  it('knows the same win told twice', () => {
    expect(sameAmount(18715, 18715.4)).toBe(true); expect(sameAmount(18000, 18715)).toBe(true); expect(sameAmount(18715, 19000)).toBe(true);
    expect(sameAmount(901, 910)).toBe(false); expect(sameAmount(18000, 19000)).toBe(false);
  });
  it('files it under a job on the list', () => {
    expect(jobFor('OPERATIONS', 'Claim approved')).toBe('Claims and reimbursements'); expect(jobFor('ACCOUNT', 'Contra COGS')).toBe('Other account work');
  });
});
