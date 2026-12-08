import { describe, expect, it } from 'vitest';
import { clientNames } from '@/lib/commandCentreScope';
import { dashboardsFor } from '@/lib/clientPortal/dashboards';

const keys = (c: { name: string; brands?: unknown }) => dashboardsFor(clientNames(c)).map((d) => d.key);

describe('which dashboards a client login may open', () => {
  it('boAt sees the boAt dashboard only', () => expect(keys({ name: 'Boat' })).toEqual(['boat']));
  it('Double Horse sees its three and not boAt', () => expect(keys({ name: 'Double Horse' })).toEqual(['dh-ads', 'dh-noon', 'dh-qc']));
  it('a client with no dashboard sees none', () => expect(keys({ name: 'Fulva' })).toEqual([]));
  it('a joint client does not pick up another client by a shared word', () => expect(keys({ name: 'Exint & Kyont', brands: [{ name: 'Exint' }, { name: 'Kyont' }] })).toEqual([]));
  it('no names, no dashboards', () => expect(dashboardsFor([])).toEqual([]));
});
