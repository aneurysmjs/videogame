import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import {
  clearLook,
  loadLook,
  LOOK_STORAGE_KEY,
  saveLook,
} from '@/modules/studio/infra/look.storage';

beforeEach(() => {
  localStorage.clear();
});

describe('the look kept in this browser', () => {
  it('holds none until the editor changes one', () => {
    expect(loadLook()).toBeNull();
  });

  it('gives back the look it was given', () => {
    const tried: Look = { ...DEFAULT_LOOK, curve: 'aces', exposure: 1.25 };

    saveLook(tried);

    expect(loadLook()).toEqual(tried);
  });

  it('keeps the picture as it was, which is a look like any other', () => {
    saveLook(LOOK_BEFORE);

    expect(loadLook()).toEqual(LOOK_BEFORE);
  });

  it('reads what is not a valid look as none: not JSON, no object, a curve it does not know, a number out of range, something a look never had', () => {
    for (const stored of [
      'not json',
      JSON.stringify('soft'),
      JSON.stringify([DEFAULT_LOOK]),
      JSON.stringify(null),
      JSON.stringify({ ...DEFAULT_LOOK, curve: 'sepia' }),
      JSON.stringify({ ...DEFAULT_LOOK, exposure: 99 }),
      JSON.stringify({ ...DEFAULT_LOOK, vignette: 1 }),
    ]) {
      localStorage.setItem(LOOK_STORAGE_KEY, stored);

      expect({ stored, look: loadLook() }).toEqual({ stored, look: null });
    }
  });

  it('gives a draft kept before the look had a number the project’s for it, and keeps the rest', () => {
    // As the editor kept one before the pipeline's numbers were the look's.
    const before = { curve: 'aces', exposure: 1.25, environment: 0.4, sky: 0.6, sun: 2 };
    localStorage.setItem(LOOK_STORAGE_KEY, JSON.stringify(before));

    expect(loadLook()).toEqual({ ...DEFAULT_LOOK, ...before });
  });

  it('holds none again once it is thrown away', () => {
    saveLook({ ...DEFAULT_LOOK, sun: 3 });

    clearLook();

    expect(loadLook()).toBeNull();
  });
});
