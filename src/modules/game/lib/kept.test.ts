import { describe, expect, it, vi } from 'vitest';
import { keptFor, keptForEach } from '@/modules/game/lib/kept';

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

describe('keptForEach', () => {
  it('makes once for each key, however often and in whatever order they are asked', () => {
    const make = vi.fn<(key: Halved) => Doubled>((key) => ({ doubled: key.n * 2 }));
    const kept = keptForEach(make);
    const two = { n: 2 };
    const three = { n: 3 };

    const first = kept(two);
    const second = kept(three);

    // Going back to an earlier key makes nothing: `keptFor` would have made it again.
    expect(kept(two)).toBe(first);
    expect(kept(three)).toBe(second);
    expect(kept(two)).toBe(first);
    expect(first).toEqual({ doubled: 4 });
    expect(second).toEqual({ doubled: 6 });
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('makes anew for another key, though it is equal to one it has', () => {
    const make = vi.fn<(key: Halved) => Doubled>((key) => ({ doubled: key.n * 2 }));
    const kept = keptForEach(make);

    const first = kept({ n: 2 });
    const second = kept({ n: 2 });

    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('keeps an answer that is null or undefined', () => {
    const nothing = vi.fn<(key: Halved) => null>(() => null);
    const missing = vi.fn<(key: Halved) => undefined>(() => undefined);
    const key = { n: 1 };
    const keptNothing = keptForEach(nothing);
    const keptMissing = keptForEach(missing);

    expect(keptNothing(key)).toBeNull();
    expect(keptNothing(key)).toBeNull();
    expect(keptMissing(key)).toBeUndefined();
    expect(keptMissing(key)).toBeUndefined();
    expect(nothing).toHaveBeenCalledTimes(1);
    expect(missing).toHaveBeenCalledTimes(1);
  });

  it('keeps each maker’s answers apart, for the same key', () => {
    const key = { n: 2 };
    const doubled = keptForEach((each: Halved) => each.n * 2);
    const squared = keptForEach((each: Halved) => each.n ** 3);

    expect(doubled(key)).toBe(4);
    expect(squared(key)).toBe(8);
    expect(doubled(key)).toBe(4);
  });
});
