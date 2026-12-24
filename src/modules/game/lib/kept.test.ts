import { describe, expect, it, vi } from 'vitest';
import { keptFor } from '@/modules/game/lib/kept';

interface Halved {
  n: number;
}

interface Doubled {
  doubled: number;
}

describe('keptFor', () => {
  it('makes once for the same key, however often it is asked', () => {
    const make = vi.fn<(key: Halved) => Doubled>((key) => ({ doubled: key.n * 2 }));
    const kept = keptFor(make);
    const key = { n: 2 };

    const first = kept(key);

    expect(kept(key)).toBe(first);
    expect(kept(key)).toBe(first);
    expect(first).toEqual({ doubled: 4 });
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('makes anew for another key, though it is equal to the last', () => {
    const make = vi.fn<(key: Halved) => Doubled>((key) => ({ doubled: key.n * 2 }));
    const kept = keptFor(make);

    const first = kept({ n: 2 });
    const second = kept({ n: 2 });

    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('keeps only the last: going back to an earlier key makes it again', () => {
    const make = vi.fn<(key: number) => number[]>((key) => [key]);
    const kept = keptFor(make);

    kept(1);
    kept(2);
    kept(1);

    expect(make).toHaveBeenCalledTimes(3);
  });

  it('keeps an answer that is null or undefined', () => {
    const make = vi.fn<(key: number) => null>(() => null);
    const kept = keptFor(make);

    kept(1);
    kept(1);

    expect(make).toHaveBeenCalledTimes(1);
  });
});
