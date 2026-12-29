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
    targets: vi.fn<Pipeline['targets']>(() => []),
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

/** How many draws each part of a frame makes on the renderer standing in. */
interface Draws {
  /** Into the shadow map: every caster once. */
  shadows: number;
  /** The frame's own. */
  frame: number;
}

/**
 * Today's renderer standing in, counting its draws as three.js does with `info.autoReset` off:
 * the shadow maps' in one sum with the frame's own, the pass called from every draw.
 */
function countingRenderer(draws: Draws) {
  const info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } };
  const fake = {
    info,
    shadowMap: {
      autoUpdate: true,
      render(lights: THREE.Light[]) {
        // As three.js's pass: nothing with no light that casts, or told to leave the maps be.
        if (fake.shadowMap.autoUpdate && lights.length > 0) {
          info.render.calls += draws.shadows;
        }
      },
    },
    render(scene: THREE.Scene) {
      const casting: THREE.Light[] = [];
      scene.traverse((object) => {
        if (object instanceof THREE.Light && object.castShadow) {
          casting.push(object);
        }
      });
      fake.shadowMap.render(casting);
      info.render.calls += draws.frame;
    },
  };

  return { renderer: fake as unknown as THREE.WebGLRenderer, info };
}

/** A scene with a sun that casts shadows. */
function sunlit(): THREE.Scene {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  scene.add(sun);

  return scene;
}

describe('today’s drawer, what it counts', () => {
  const camera = new THREE.PerspectiveCamera();

  it('counts the draws into the shadow map apart, of a frame’s draws', () => {
    const { renderer, info } = countingRenderer({ shadows: 40, frame: 50 });
    const drawer = classicDrawerOf(renderer);

    expect(drawer.counts()).toMatchObject({ drawCalls: 0, shadowDraws: 0 });
    drawer.draw(sunlit(), camera);

    expect(drawer.counts()).toMatchObject({ drawCalls: 90, shadowDraws: 40 });
    // The game starts three.js's sum over itself, each frame.
    info.render.calls = 0;
    drawer.draw(sunlit(), camera);
    expect(drawer.counts()).toMatchObject({ drawCalls: 90, shadowDraws: 40 });
  });

  it('counts none where nothing casts a shadow (the low tier)', () => {
    const { renderer } = countingRenderer({ shadows: 40, frame: 50 });
    const drawer = classicDrawerOf(renderer);

    drawer.draw(new THREE.Scene(), camera);

    expect(drawer.counts()).toMatchObject({ drawCalls: 50, shadowDraws: 0 });
  });

  it('keeps the frame’s count through the scope’s lens, which draws no shadows again', () => {
    const { renderer } = countingRenderer({ shadows: 40, frame: 50 });
    const drawer = classicDrawerOf(renderer);
    const scene = sunlit();

    drawer.draw(scene, camera);
    drawer.drawAgain(scene, camera);

    expect(drawer.counts()).toMatchObject({ drawCalls: 140, shadowDraws: 40 });
  });

  it('keeps the count through a pipeline’s later draws, which cast no shadow', () => {
    const { renderer } = countingRenderer({ shadows: 40, frame: 50 });
    const { pipeline } = fakePipeline();
    const scene = sunlit();
    // As a pipeline: the world, then a pass of its own over the frame.
    pipeline.draw.mockImplementation((world, eye) => {
      renderer.render(world, eye);
      renderer.render(new THREE.Scene(), eye);
    });
    const drawer = classicDrawerOf(renderer, pipeline);

    drawer.draw(scene, camera);

    expect(drawer.counts()).toMatchObject({ drawCalls: 140, shadowDraws: 40 });
  });

  it('changes nothing three.js’s pass is given or does', () => {
    const { renderer } = countingRenderer({ shadows: 40, frame: 50 });
    const pass = renderer.shadowMap as unknown as { render: (...given: unknown[]) => void };
    const given: unknown[][] = [];
    const callers: unknown[] = [];
    pass.render = function (...each: unknown[]) {
      given.push(each);
      callers.push(this);
    };
    classicDrawerOf(renderer);
    const lights = [new THREE.DirectionalLight()];
    const scene = new THREE.Scene();

    pass.render(lights, scene, camera);

    expect(given).toEqual([[lights, scene, camera]]);
    expect(callers).toEqual([renderer.shadowMap]);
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
