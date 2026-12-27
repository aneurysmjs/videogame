import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { classicDrawerOf } from '@/modules/game/engine/drawer';
import type { Pipeline } from '@/modules/game/engine/pipeline';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';

const LOOK: Look = { ...LOOK_BEFORE, curve: 'soft', bloom: 0.5 };

/** One draw today's renderer was asked for, and whether the shadows were drawn for it. */
interface Drawn {
  scene: THREE.Scene;
  camera: THREE.Camera;
  shadows: boolean;
}

/** Today's renderer standing in (jsdom has no WebGL): what it was asked, in order. */
function fakeRenderer() {
  const drawn: Drawn[] = [];
  const told: string[] = [];
  const fake = {
    shadowMap: { autoUpdate: true },
    render(scene: THREE.Scene, camera: THREE.Camera) {
      drawn.push({ scene, camera, shadows: fake.shadowMap.autoUpdate });
    },
    dispose: () => told.push('renderer'),
    forceContextLoss: () => told.push('context'),
  };

  return { renderer: fake as unknown as THREE.WebGLRenderer, drawn, told };
}

/** A pipeline standing in: what it was asked. */
function fakePipeline(told: string[] = [], blooms = true) {
  const square = new THREE.WebGLRenderTarget(1, 1);
  const pipeline = {
    blooms,
    draw: vi.fn<Pipeline['draw']>(),
    drawLens: vi.fn<Pipeline['drawLens']>(),
    lensSquare: vi.fn<Pipeline['lensSquare']>(() => ({
      target: square,
      develop: (light) => light,
    })),
    setLook: vi.fn<Pipeline['setLook']>(),
    running: vi.fn<Pipeline['running']>(() => ['world', 'copy', 'bloom', 'output']),
    dispose: vi.fn<Pipeline['dispose']>(() => {
      told.push('pipeline');
    }),
  } satisfies Pipeline;

  return { pipeline, square };
}

describe('today’s drawer, with no pipeline', () => {
  it('draws a frame in one draw of the renderer’s, as it always did', () => {
    const { renderer, drawn } = fakeRenderer();
    const drawer = classicDrawerOf(renderer);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();

    drawer.draw(scene, camera);

    expect(drawn).toEqual([{ scene, camera, shadows: true }]);
  });

  it('has no passes to name, spreads no light, and takes a look without a word', () => {
    const drawer = classicDrawerOf(fakeRenderer().renderer);

    expect(drawer.passes()).toBeNull();
    expect(drawer.glows).toBe(false);
    expect(() => drawer.setLook(LOOK)).not.toThrow();
  });

  it('gives the scope the square it always had: encoded under a curve, none to develop', () => {
    const drawer = classicDrawerOf(fakeRenderer().renderer);

    const curved = drawer.lensTarget(true);
    const plain = drawer.lensTarget(false);

    expect(curved.encoded).toBe(true);
    expect(plain.encoded).toBe(false);
    expect(curved.develop).toBeUndefined();
    expect(plain.develop).toBeUndefined();
    curved.target.dispose();
    plain.target.dispose();
  });

  it('draws the scope’s view itself, the shadows as the frame drew them', () => {
    const { renderer, drawn } = fakeRenderer();
    const drawer = classicDrawerOf(renderer);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();

    drawer.drawAgain(scene, camera);

    expect(drawn).toEqual([{ scene, camera, shadows: false }]);
    expect(renderer.shadowMap.autoUpdate).toBe(true);
  });
});

describe('today’s drawer, with a pipeline', () => {
  it('draws a frame through the pipeline, and never by itself', () => {
    const { renderer, drawn } = fakeRenderer();
    const { pipeline } = fakePipeline();
    const drawer = classicDrawerOf(renderer, pipeline);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();

    drawer.draw(scene, camera);

    expect(pipeline.draw).toHaveBeenCalledExactlyOnceWith(scene, camera);
    expect(drawn).toEqual([]);
  });

  it('names the passes the pipeline runs now', () => {
    const { pipeline } = fakePipeline();
    const drawer = classicDrawerOf(fakeRenderer().renderer, pipeline);

    expect(drawer.passes()).toEqual(['world', 'copy', 'bloom', 'output']);

    pipeline.running.mockReturnValue(['world', 'output']);
    expect(drawer.passes()).toEqual(['world', 'output']);
  });

  it('spreads light where the pipeline’s tier has a bloom, and only there', () => {
    const { renderer } = fakeRenderer();

    expect(classicDrawerOf(renderer, fakePipeline([], true).pipeline).glows).toBe(true);
    expect(classicDrawerOf(renderer, fakePipeline([], false).pipeline).glows).toBe(false);
  });

  it('gives the pipeline each look it is given', () => {
    const { pipeline } = fakePipeline();
    const drawer = classicDrawerOf(fakeRenderer().renderer, pipeline);

    drawer.setLook(LOOK);
    drawer.setLook(LOOK_BEFORE);

    expect(pipeline.setLook.mock.calls).toEqual([[LOOK], [LOOK_BEFORE]]);
  });

  it('gives the scope the pipeline’s square of light, whatever the curve: the lens develops it', () => {
    const { pipeline, square } = fakePipeline();
    const drawer = classicDrawerOf(fakeRenderer().renderer, pipeline);

    for (const curved of [true, false]) {
      const lens = drawer.lensTarget(curved);

      expect(lens.target).toBe(square);
      // Light, not the screen's colours: nothing for the lens to decode.
      expect(lens.encoded).toBe(false);
      expect(lens.develop).toBeTypeOf('function');
    }
  });

  it('draws the scope’s view through the pipeline', () => {
    const { renderer, drawn } = fakeRenderer();
    const { pipeline } = fakePipeline();
    const drawer = classicDrawerOf(renderer, pipeline);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();

    drawer.drawAgain(scene, camera);

    expect(pipeline.drawLens).toHaveBeenCalledExactlyOnceWith(scene, camera);
    expect(drawn).toEqual([]);
  });

  it('lets go of the pipeline before the renderer and its context', () => {
    const { renderer, told } = fakeRenderer();
    const { pipeline } = fakePipeline(told);
    const drawer = classicDrawerOf(renderer, pipeline);

    drawer.dispose();

    expect(told).toEqual(['pipeline', 'renderer', 'context']);
  });
});
