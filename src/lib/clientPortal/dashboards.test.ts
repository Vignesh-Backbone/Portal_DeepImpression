import { describe, expect, it } from 'vitest';
import { clientNames } from '@/lib/commandCentreScope';
import { dashboardsFor } from '@/lib/clientPortal/dashboards';

const keys = (c: { name: string; brands?: unknown }) => dashboardsFor(clientNames(c)).map((d) => d.key);

describe('which dashboards a client login may open', () => {
  it('boAt sees the boAt dashboard only', () => expect(keys({ name: 'Boat' })).toEqual(['boat']));
  it('Double Horse sees its three and not boAt', () => expect(keys({ name: 'Double Horse' })).toEqual(['dh-ads', 'dh-noon', 'dh-qc']));
  it('a brand with a Marketplace Dashboard sees its own', () => expect(keys({ name: 'Fulva' })).toEqual(['market-fulva']));
  it('a client with no dashboard sees none', () => expect(keys({ name: 'Nibit' })).toEqual([]));
  it('Exint & Kyont sees the dashboard of its parent company, Arabgraph, and nothing else', () => expect(keys({ name: 'Exint & Kyont', brands: [{ name: 'Exint' }, { name: 'Kyont' }] })).toEqual(['market-arabgraph']));
  it('a joint client does not pick up another client by a shared word', () => expect(keys({ name: 'BSY & Malano' })).toEqual(['market-bsy-noni']));
  it('no names, no dashboards', () => expect(dashboardsFor([])).toEqual([]));
});
