import { describe, expect, it } from 'vitest';
import { sameData, stableJson, tidyData } from '@/modules/game/lib/stableJson';

describe('stableJson', () => {
  it('writes JSON as the formatter does: two spaces, a newline at the end', () => {
    expect(stableJson({ a: 1, b: [1, 2], c: { d: 'e' } })).toBe(
      '{\n  "a": 1,\n  "b": [1, 2],\n  "c": {\n    "d": "e"\n  }\n}\n',
    );
  });

  it('puts a list on one line while it fits, and one item a line after', () => {
    const fits = { names: ['a'.repeat(40), 'b'.repeat(41)] };
    const long = { names: ['a'.repeat(40), 'b'.repeat(42)] };

    expect(stableJson(fits)).toBe(`{\n  "names": ["${'a'.repeat(40)}", "${'b'.repeat(41)}"]\n}\n`);
    expect(stableJson(long)).toBe(
      `{\n  "names": [\n    "${'a'.repeat(40)}",\n    "${'b'.repeat(42)}"\n  ]\n}\n`,
    );
  });

  it('counts the comma after a list against the width', () => {
    const list = ['a'.repeat(40), 'b'.repeat(41)];

    expect(stableJson({ names: list })).toContain('"names": ["');
    expect(stableJson({ names: list, more: 1 })).toContain('"names": [\n');
  });

  it('breaks a list of objects, and a table, and fills a long list of numbers', () => {
    expect(stableJson([{ a: 1 }])).toBe('[\n  {\n    "a": 1\n  }\n]\n');
    expect(
      stableJson([
        [1, 2],
        [3, 4],
      ]),
    ).toBe('[\n  [1, 2],\n  [3, 4]\n]\n');
    expect(stableJson([['a'], ['b']])).toBe('[["a"], ["b"]]\n');

    const numbers = Array.from({ length: 30 }, (_, at) => 1000 + at);
    const lines = stableJson(numbers).split('\n');
    expect(lines[1]).toBe(`  ${numbers.slice(0, 16).join(', ')},`);
    expect(lines.every((line) => line.length <= 100)).toBe(true);
    expect(JSON.parse(lines.join('\n'))).toEqual(numbers);
  });

  it('leaves out a key with nothing in it, as JSON does', () => {
    expect(stableJson({ a: 1, b: undefined })).toBe('{\n  "a": 1\n}\n');
  });

  it('puts the keys in the order the file has them, at any depth and in lists', () => {
    const file = { id: 'x', tuning: { speed: 1, range: 2 }, cues: [{ file: 'a', volume: 1 }] };
    const sent = { cues: [{ volume: 0.5, file: 'b' }], tuning: { range: 3, speed: 4 }, id: 'x' };

    expect(Object.keys(tidyData(sent, file) as object)).toEqual(['id', 'tuning', 'cues']);
    expect(stableJson(sent, file)).toBe(
      stableJson({ id: 'x', tuning: { speed: 4, range: 3 }, cues: [{ file: 'b', volume: 0.5 }] }),
    );
  });

  it('keeps a key the file lacks, after the others', () => {
    expect(Object.keys(tidyData({ new: 1, old: 2 }, { old: 0 }) as object)).toEqual(['old', 'new']);
  });

  it('writes numbers as a person would, without a slider’s arithmetic noise', () => {
    expect(stableJson({ a: 0.1 + 0.2, b: -0, c: 2.3000000000000003, d: 1e-7 })).toBe(
      stableJson({ a: 0.3, b: 0, c: 2.3, d: 1e-7 }),
    );
  });

  it('tells the same data apart from changed data, whatever the order and the noise', () => {
    expect(sameData({ a: 0.1 + 0.2, b: [{ c: 1, d: 2 }] }, { b: [{ d: 2, c: 1 }], a: 0.3 })).toBe(
      true,
    );
    expect(sameData({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
    expect(sameData({ a: [1, 2] }, { a: [1, 2, 3] })).toBe(false);
  });
});
