import { describe, expect, it } from 'vitest';
import { clientNames } from '@/lib/commandCentreScope';
import { byRegion, dashboardsFor, inRegions, regionOfCurrency, regionsOf } from '@/lib/clientPortal/dashboards';

const keys = (c: { name: string; brands?: unknown }) => dashboardsFor(clientNames(c)).map((d) => d.key);

describe('which dashboards a client login may open', () => {
  it('boAt sees the boAt dashboard only', () => expect(keys({ name: 'Boat' })).toEqual(['boat']));
  it('Double Horse sees its three and not boAt', () => expect(keys({ name: 'Double Horse' })).toEqual(['dh-ads', 'dh-noon']));
  it('Double Horse sees India and UAE as two groups', () => expect(byRegion(dashboardsFor(clientNames({ name: 'Double Horse' }))).map((g) => [g.region, g.items.map((d) => d.key)])).toEqual([['India', ['dh-ads']], ['UAE', ['dh-noon']]]));
  it('pages with no country come last, in one group', () => expect(byRegion([{ k: 1 }, { k: 2, region: 'UAE' }]).map((g) => g.region)).toEqual(['UAE', null]));
  it('a brand with a Marketplace Dashboard sees its own', () => expect(keys({ name: 'Fulva' })).toEqual(['market-fulva']));
  it('a client with no dashboard sees none', () => expect(keys({ name: 'Nibit' })).toEqual([]));
  it('Exint & Kyont sees the dashboard of its parent company, Arabgraph, and nothing else', () => expect(keys({ name: 'Exint & Kyont', brands: [{ name: 'Exint' }, { name: 'Kyont' }] })).toEqual(['market-arabgraph']));
  it('a joint client does not pick up another client by a shared word', () => expect(keys({ name: 'BSY & Malano' })).toEqual(['market-bsy-noni', 'market-bsy-india', 'market-bsy-uk']));
  it('a client with a page per country sees which is which', () => expect(dashboardsFor(['bsy']).map((d) => d.label)).toEqual(['Your full dashboard · BSY Noni', 'Your full dashboard · BSY India', 'Your full dashboard · BSY UK']));
  it('no names, no dashboards', () => expect(dashboardsFor([])).toEqual([]));
});

describe('logins limited to some countries', () => {
  const dh = dashboardsFor(['doublehorse']);
  it('no limit: everything', () => expect(inRegions(dh, []).map((d) => d.key)).toEqual(['dh-ads', 'dh-noon']));
  it('UAE only: just Noon', () => expect(inRegions(dh, ['UAE']).map((d) => d.key)).toEqual(['dh-noon']));
  it('a page with no country is left out of a limited login', () => expect(inRegions([{ region: undefined }, { region: 'UAE' }], ['UAE'])).toEqual([{ region: 'UAE' }]));
  it('the choices for Double Horse', () => expect(regionsOf(['doublehorse'])).toEqual(['India', 'UAE']));
  it('figures by currency', () => { expect(regionOfCurrency('AED')).toBe('UAE'); expect(regionOfCurrency('INR')).toBe('India'); expect(regionOfCurrency('USD')).toBeNull(); });
});
