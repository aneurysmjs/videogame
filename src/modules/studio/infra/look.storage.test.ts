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

  it('reads what is not a valid look as none: not JSON, a curve it does not know, a number out of range', () => {
    for (const stored of [
      'not json',
      JSON.stringify({ ...DEFAULT_LOOK, curve: 'sepia' }),
      JSON.stringify({ ...DEFAULT_LOOK, exposure: 99 }),
      JSON.stringify({ curve: 'soft' }),
      JSON.stringify({ ...DEFAULT_LOOK, bloom: 1 }),
    ]) {
      localStorage.setItem(LOOK_STORAGE_KEY, stored);

      expect(loadLook()).toBeNull();
    }
  });

  it('holds none again once it is thrown away', () => {
    saveLook({ ...DEFAULT_LOOK, sun: 3 });

    clearLook();

    expect(loadLook()).toBeNull();
  });
});
