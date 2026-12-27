import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDERER } from '@/modules/game/lib/renderer';
import {
  loadRenderer,
  RENDERER_STORAGE_KEY,
  saveRenderer,
} from '@/modules/studio/infra/renderer.storage';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the renderer kept in this browser', () => {
  it('is today’s while nothing is kept', () => {
    expect(loadRenderer()).toBe(DEFAULT_RENDERER);
  });

  it('is read back as it was saved', () => {
    saveRenderer('webgpu');

    expect(localStorage.getItem(RENDERER_STORAGE_KEY)).toBe('webgpu');
    expect(loadRenderer()).toBe('webgpu');

    saveRenderer('webgl2');

    expect(loadRenderer()).toBe('webgl2');
  });

  it('is today’s when what is kept is no choice', () => {
    localStorage.setItem(RENDERER_STORAGE_KEY, 'vulkan');

    expect(loadRenderer()).toBe(DEFAULT_RENDERER);
  });

  it('is today’s where storage cannot be read, and saving there does nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(loadRenderer()).toBe(DEFAULT_RENDERER);
    expect(() => saveRenderer('webgpu')).not.toThrow();
  });
});
