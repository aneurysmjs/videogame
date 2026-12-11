import { describe, expect, it } from 'vitest';
import { sameData, stableJson, tidyData } from '@/modules/game/lib/stableJson';

describe('stableJson', () => {
  it('writes JSON as the formatter does: two spaces, a newline at the end', () => {
    expect(stableJson({ a: 1, b: [1, 2], c: { d: 'e' } })).toBe(
      '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ],\n  "c": {\n    "d": "e"\n  }\n}\n',
    );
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
