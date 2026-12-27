import { describe, expect, it } from 'vitest';
import {
  ASKED_FOR,
  DEFAULT_RENDERER,
  fellBack,
  parseRenderer,
  RENDERERS,
} from '@/modules/game/lib/renderer';

describe('the choice of renderer', () => {
  it('is today’s renderer unless another is picked', () => {
    expect(DEFAULT_RENDERER).toBe('classic');
    expect(ASKED_FOR[DEFAULT_RENDERER]).toEqual({ renderer: 'WebGLRenderer', backend: 'WebGL 2' });
  });

  it('offers today’s renderer, and the new one on each of its backends', () => {
    expect(RENDERERS).toEqual(['classic', 'webgpu', 'webgl2']);
    expect(ASKED_FOR.webgpu).toEqual({ renderer: 'WebGPURenderer', backend: 'WebGPU' });
    expect(ASKED_FOR.webgl2).toEqual({ renderer: 'WebGPURenderer', backend: 'WebGL 2' });
  });
});

describe('parseRenderer', () => {
  it.each(RENDERERS)('reads %s as itself', (renderer) => {
    expect(parseRenderer(renderer)).toBe(renderer);
  });

  it.each([null, undefined, '', 'webgl', 'WEBGPU', 'vulkan', 2, {}, ['webgpu']])(
    'reads %j, which is no choice, as the default',
    (kept) => {
      expect(parseRenderer(kept)).toBe(DEFAULT_RENDERER);
    },
  );
});

describe('fellBack', () => {
  it.each(RENDERERS)('says %s drawn by what it asks for did not fall back', (renderer) => {
    expect(fellBack(renderer, ASKED_FOR[renderer])).toBe(false);
  });

  it('says WebGPU asked for and drawn through WebGL 2 fell back', () => {
    expect(fellBack('webgpu', { renderer: 'WebGPURenderer', backend: 'WebGL 2' })).toBe(true);
  });

  it('says the new renderer asked for and today’s drawing fell back (a phone)', () => {
    expect(fellBack('webgpu', ASKED_FOR.classic)).toBe(true);
    expect(fellBack('webgl2', ASKED_FOR.classic)).toBe(true);
  });
});
