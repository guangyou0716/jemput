import { describe, expect, it } from 'vitest';
import { csvField, toCsv } from './csv';

describe('csvField', () => {
  it.each([
    ['plain', 'plain'],
    [42, '42'],
    ['a,b', '"a,b"'],
    ['say "hi"', '"say ""hi"""'],
    ['two\nlines', '"two\nlines"'],
    [' padded', '" padded"'],
    ['Van 1 · morning', 'Van 1 · morning'],
    ['校车', '校车']
  ])('%j -> %j', (input, out) => {
    expect(csvField(input)).toBe(out);
  });

  it.each(['=1+1', '+60', '-2', '@SUM(A1)', '\tx'])(
    'neutralises a spreadsheet formula in %j',
    (input) => {
      const out = csvField(input);
      expect(out.replace(/^"/, '').startsWith("'")).toBe(true);
    }
  );

  it('does not touch negative numbers passed as numbers', () => {
    expect(csvField(-2)).toBe('-2');
  });
});

describe('toCsv', () => {
  it('joins with commas and CRLF, starts with a BOM and ends with CRLF', () => {
    expect(toCsv([['a', 'b'], [], [1, 'x,y']])).toBe('\uFEFFa,b\r\n\r\n1,"x,y"\r\n');
  });
});
