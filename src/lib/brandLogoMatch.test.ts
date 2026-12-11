import { describe, expect, it } from 'vitest';
import { logoFor } from './brandLogoMatch';

const clients = [{ id: 'c1', name: 'boAt', logoUrl: 'boat.png' }, { id: 'c2', name: 'Double Horse', logoUrl: 'dh.png' }, { id: 'c3', name: 'Jins Group', logoUrl: null }];
describe('brand logos', () => {
  it('matches by client id first', () => expect(logoFor(clients, { clientId: 'c2', name: 'anything' })).toBe('dh.png'));
  it('matches by name, ignoring case, spaces and suffixes', () => {
    expect(logoFor(clients, { name: 'boAt KSA' })).toBe('boat.png');
    expect(logoFor(clients, { name: 'Double Horse India' })).toBe('dh.png');
  });
  it('gives nothing when there is no logo or no match', () => {
    expect(logoFor(clients, { name: 'Jins Group' })).toBeNull();
    expect(logoFor(clients, { name: 'Salpido' })).toBeNull();
  });
});
