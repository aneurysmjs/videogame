import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classicSurroundings,
  createLights,
  createPicture,
  SKY,
  SOFT,
} from '@/modules/game/engine/look';
import { type Look, LOOK_BEFORE } from '@/modules/game/lib/look';
import { lightOf } from '@/modules/game/lib/sky';

const LOOK: Look = {
  ...LOOK_BEFORE,
  curve: 'soft',
  exposure: 1.2,
  environment: 0.4,
  sky: 0.5,
  sun: 2.5,
};

/** The surroundings three.js would make from a picture of them: it has no WebGL here. */
function fakeEnvironments() {
  const made: THREE.WebGLRenderTarget[] = [];
  const pictures: THREE.Texture[] = [];
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromEquirectangular').mockImplementation((picture) => {
    pictures.push(picture);
    const target = new THREE.WebGLRenderTarget(4, 4);
    made.push(target);

    // three.js's types name a cube's target; what it gives is a flat one, as this is.
    return target as unknown as THREE.WebGLCubeRenderTarget;
  });

  return { made, pictures };
}

/** A renderer as the picture sets it, a scene and its two lights. */
function stage() {
  const renderer = { toneMapping: THREE.NoToneMapping, toneMappingExposure: 1 };
  const scene = new THREE.Scene();
  const lights = createLights();
  const picture = createPicture({
    renderer,
    scene,
    lights,
    surroundings: classicSurroundings(renderer as unknown as THREE.WebGLRenderer),
  });

  return { renderer, scene, lights, picture };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createLights', () => {
  it('makes the sky’s light and the sun, dark until a look says how strong', () => {
    const { sky, sun } = createLights();

    expect(sky).toBeInstanceOf(THREE.HemisphereLight);
    expect(sun).toBeInstanceOf(THREE.DirectionalLight);
    expect(sky.intensity).toBe(0);
    expect(sun.intensity).toBe(0);
    // The sun stands high, in front and to one side: shadows fall behind what it lights.
    expect(sun.position.y).toBeGreaterThan(Math.hypot(sun.position.x, sun.position.z));
  });
});

describe('createPicture', () => {
  it('draws the picture as it was with no curve, no surroundings and the old lights', () => {
    const environments = fakeEnvironments();
    const { renderer, scene, lights, picture } = stage();

    picture.set(LOOK_BEFORE);

    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(scene.environment).toBeNull();
    expect(lights.sky.intensity).toBe(1.2);
    expect(lights.sun.intensity).toBe(2);
    // Nothing reads the surroundings: their picture is never made.
    expect(environments.made).toHaveLength(0);
  });

  it('sets the curve, the exposure, the surroundings’ strength and the two lights', () => {
    const environments = fakeEnvironments();
    const { renderer, scene, lights, picture } = stage();

    picture.set(LOOK);

    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.2);
    expect(scene.environment).toBe(environments.made[0].texture);
    expect(scene.environmentIntensity).toBe(0.4);
    expect(lights.sky.intensity).toBe(0.5);
    expect(lights.sun.intensity).toBe(2.5);
  });

  it('knows each curve as three.js’s own', () => {
    fakeEnvironments();
    const { renderer, picture } = stage();
    const curves = {
      soft: THREE.CustomToneMapping,
      neutral: THREE.NeutralToneMapping,
      agx: THREE.AgXToneMapping,
      aces: THREE.ACESFilmicToneMapping,
    } as const;

    for (const [curve, mapping] of Object.entries(curves)) {
      picture.set({ ...LOOK, curve: curve as keyof typeof curves });
      expect(renderer.toneMapping).toBe(mapping);
    }
  });

  it('still dims and brightens with no curve, by clipping what is multiplied', () => {
    const { renderer, picture } = stage();

    picture.set({ ...LOOK_BEFORE, exposure: 1.5 });

    expect(renderer.toneMapping).toBe(THREE.LinearToneMapping);
    expect(renderer.toneMappingExposure).toBe(1.5);
  });

  it('makes the surroundings once, from the sky’s colours, however many looks use them', () => {
    const environments = fakeEnvironments();
    const { scene, picture } = stage();

    picture.set(LOOK);
    picture.set({ ...LOOK, environment: 1 });
    picture.set(LOOK_BEFORE);
    picture.set(LOOK);

    expect(environments.made).toHaveLength(1);
    expect(scene.environment).toBe(environments.made[0].texture);

    const [picture0] = environments.pictures;
    const { data, width, height } = picture0.image as {
      data: Uint16Array;
      width: number;
      height: number;
    };
    expect(picture0.mapping).toBe(THREE.EquirectangularReflectionMapping);
    expect(picture0.colorSpace).toBe(THREE.LinearSRGBColorSpace);
    expect(data).toHaveLength(width * height * 4);
    // Its first row is straight down: the ground's colour, as light.
    expect(THREE.DataUtils.fromHalfFloat(data[1])).toBeCloseTo(lightOf(SKY.ground).g, 2);
  });

  it('takes the surroundings off the scene and lets them go', () => {
    const environments = fakeEnvironments();
    const { scene, picture } = stage();
    picture.set(LOOK);
    const gone = vi.spyOn(environments.made[0], 'dispose');

    picture.dispose();

    expect(scene.environment).toBeNull();
    expect(gone).toHaveBeenCalledOnce();
  });
});

describe('the soft curve', () => {
  it('is written where three.js leaves a game its own curve, once', () => {
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;

    expect(chunk).not.toContain('vec3 CustomToneMapping( vec3 color ) { return color; }');
    expect(chunk.match(/vec3 CustomToneMapping\(/g)).toHaveLength(1);
    expect(chunk).toContain('toneMappingExposure');
  });

  it('bends where the curve written as nodes does: both read the same two numbers', () => {
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;

    expect(SOFT).toEqual({ start: 0.8, paling: 0.15 });
    expect(chunk).toContain(`const float start = ${SOFT.start.toFixed(2)};`);
    expect(chunk).toContain(`const float paling = ${SOFT.paling.toFixed(2)};`);
  });
});

describe('SKY', () => {
  it('meets the ground in the colour the stage’s background and fog are', () => {
    expect(SKY.horizon).toBe('#9ccbea');
  });
});
