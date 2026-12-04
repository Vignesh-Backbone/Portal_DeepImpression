import { describe, expect, it } from 'vitest';
import { toggleReaction } from './reactions';

describe('toggleReaction', () => {
  it('adds and removes my reaction', () => {
    const a = toggleReaction(null, 'party', 'u1');
    expect(a).toEqual({ party: ['u1'] });
    const b = toggleReaction(a, 'party', 'u2');
    expect(b).toEqual({ party: ['u1', 'u2'] });
    expect(toggleReaction(b, 'party', 'u1')).toEqual({ party: ['u2'] });
  });
  it('drops empty lists and ignores junk', () => {
    expect(toggleReaction({ party: ['u1'], bad: 'x' }, 'party', 'u1')).toEqual({});
  });
});
