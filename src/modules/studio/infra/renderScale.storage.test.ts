import { beforeEach, describe, expect, it } from 'vitest';
import { RENDER_SCALE } from '@/modules/game/lib/quality';
import {
  loadRenderScale,
  RENDER_SCALE_STORAGE_KEY,
  saveRenderScale,
} from '@/modules/studio/infra/renderScale.storage';

beforeEach(() => {
  localStorage.clear();
});

describe('the render scale kept in this browser', () => {
  it('holds none until the editor sets one: the tier’s own is drawn at', () => {
    expect(loadRenderScale()).toBeNull();
  });

  it('gives back the scale it was given', () => {
    saveRenderScale(0.75);

    expect(loadRenderScale()).toBe(0.75);
  });

  it('holds none again once it is given none', () => {
    saveRenderScale(0.5);

    saveRenderScale(null);

    expect(loadRenderScale()).toBeNull();
    expect(localStorage.getItem(RENDER_SCALE_STORAGE_KEY)).toBeNull();
  });

  it('reads what is no scale as none: no number, one no slider gives', () => {
    for (const stored of ['half', '', '0', String(RENDER_SCALE.max + 1), 'null', '[1]']) {
      localStorage.setItem(RENDER_SCALE_STORAGE_KEY, stored);

      expect({ stored, scale: loadRenderScale() }).toEqual({ stored, scale: null });
    }
  });
});
