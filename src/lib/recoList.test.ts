import { describe, expect, it } from 'vitest';
import { mayOpenReco, recoName, recoOwner } from './recoList';

describe('reconciliation files', () => {
  it('reads brand, platform and period from the name', () => {
    expect(recoName('Hammer_Zepto_Account_Reco_Oct-Dec-2026.xlsx')).toEqual({ brand: 'Hammer', platform: 'Zepto', period: 'Oct-Dec-2026' });
    expect(recoName('Double_Horse_Swiggy_Instamart_Account_Reco_Dec-2026.xlsx')).toEqual({ brand: 'Double Horse', platform: 'Swiggy Instamart', period: 'Dec-2026' });
    expect(recoName('Double Horse_Amazon_Account-Reco.xlsx')).toEqual({ brand: 'Double Horse', platform: 'Amazon', period: '' });
    expect(recoName('Zepto_Account_Reco.xlsx')).toBeNull();
    expect(recoName('Hammer_Zepto_Invoice_Price.xlsx')).toBeNull();
    expect(recoName('Hammer_Zepto_Account_Reco_Oct-Dec-2026.csv')).toBeNull();
  });

  const privates = [{ slug: 'hammer', label: 'HAMMER', prefix: 'Hammer_' }];
  const clients = [{ id: 'c1', name: 'Double Horse', accountLeadId: 'kam1', brands: [{ name: 'Manjilas' }] }, { id: 'c2', name: 'Hammer Audio', accountLeadId: null }];
  it('knows whose a file is', () => {
    expect(recoOwner('Hammer', privates, clients)).toEqual({ kind: 'private', slug: 'hammer', label: 'HAMMER' });
    expect(recoOwner('double horse', privates, clients)).toMatchObject({ kind: 'client', clientId: 'c1' });
    expect(recoOwner('Manjilas', privates, clients)).toMatchObject({ kind: 'client', clientId: 'c1' });
    expect(recoOwner('Unknown Brand', privates, clients)).toEqual({ kind: 'none', label: 'Unknown Brand' });
  });

  it('keeps a private brand to its own people, also from admins', () => {
    const hammer = recoOwner('Hammer', privates, clients), dh = recoOwner('Double Horse', privates, clients), none = recoOwner('X', privates, clients);
    const admin = { id: 'a', isAdmin: true, seesAll: true, viewingAs: false, privateSlugs: [] as string[] }, vineeth = { ...admin, id: 'v', privateSlugs: ['hammer'] };
    const kam = { id: 'kam1', isAdmin: false, seesAll: false, viewingAs: false, privateSlugs: [] as string[] }, other = { ...kam, id: 'kam2' };
    expect(mayOpenReco(hammer, vineeth)).toBe(true);
    expect(mayOpenReco(hammer, admin)).toBe(false);
    expect(mayOpenReco(hammer, { ...vineeth, viewingAs: true })).toBe(false);
    expect(mayOpenReco(dh, admin)).toBe(true);
    expect(mayOpenReco(dh, kam)).toBe(true);
    expect(mayOpenReco(dh, other)).toBe(false);
    expect(mayOpenReco(none, admin)).toBe(true);
    expect(mayOpenReco(none, kam)).toBe(false);
  });
});
