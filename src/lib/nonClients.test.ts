import { describe, expect, it } from 'vitest';
import { MARKET } from '@/lib/marketDashboard';
import { brandLoginId, brandOfLoginId, isBrandLoginId, isNonClientName, mayManageBrandLogins } from '@/lib/nonClients';

describe('non-client brands', () => {
  it('keeps a private brand\'s logins under a made-up id', () => {
    expect(brandLoginId('hammer')).toBe('brand:hammer');
    expect(brandOfLoginId('brand:hammer')).toBe('hammer');
    expect(isBrandLoginId('brand:hammer')).toBe(true);
  });
  it('never reads a client id, or a page that is not private, as a brand', () => {
    expect(brandOfLoginId('cmx9vaffz0000qt851pq2qa1v')).toBeNull();
    expect(brandOfLoginId(null)).toBeNull();
    expect(brandOfLoginId('brand:')).toBeNull();
    expect(brandOfLoginId('brand:nothing-here')).toBeNull();
    expect(brandOfLoginId('brand:constructor')).toBeNull();
    const open = Object.keys(MARKET).find((k) => !MARKET[k].onlyFor) as string;
    expect(brandOfLoginId(`brand:${open}`)).toBeNull(); // a client's page can never be reached through a brand login
  });
  it('lets only the people the page names manage its logins', () => {
    const [vineeth, prejith] = MARKET.hammer.onlyFor as string[];
    expect(mayManageBrandLogins('hammer', vineeth)).toBe(true);
    expect(mayManageBrandLogins('hammer', prejith)).toBe(true);
    expect(mayManageBrandLogins('hammer', 'cbsdang7pee2e9bgyb6iohs97')).toBe(false); // Arun, who sees every client
    expect(mayManageBrandLogins('hammer', null)).toBe(false);
  });
  it('knows the dashboards-only clients by name', () => {
    expect(isNonClientName('Bharat Roots')).toBe(true);
    expect(isNonClientName('bharat-roots ')).toBe(true);
    expect(isNonClientName('Boat')).toBe(false);
    expect(isNonClientName('')).toBe(false);
  });
});
