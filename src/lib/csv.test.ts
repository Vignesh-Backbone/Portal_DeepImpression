import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('toCsv', () => {
  it('quotes commas and quotes, rounds numbers and defuses formulas', () => {
    const out = toCsv(['a', 'b'], [['x, y', 1.239], ['say "hi"', null], ['=SUM(A1)', -5]]);
    expect(out).toBe('﻿a,b\r\n"x, y",1.24\r\n"say ""hi""",\r\n\'=SUM(A1),-5');
  });
});
