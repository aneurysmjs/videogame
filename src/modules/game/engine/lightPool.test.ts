import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createLightPool, type LightOffer } from '@/modules/game/engine/lightPool';
import type { Vec3 } from '@/modules/game/lib/level';
import type { LightBudget } from '@/modules/game/lib/lightPool';
import { LIGHTS_AS_EVER } from '@/modules/game/lib/quality';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const EYE = vec(0, 2, 8);

const lightsIn = (scene: THREE.Scene) =>
  scene.children.filter((object): object is THREE.PointLight => object instanceof THREE.PointLight);

/** A blast's light at `x`, `age` seconds old, in `colour`. */
const blast = (x: number, age: number, colour = '#ff8800'): LightOffer => ({
  kind: 'blast',
  at: vec(x, 1, 0),
  color: new THREE.Color(colour),
  intensity: 40,
  reach: 12,
  age,
});

const beam: LightOffer = {
  kind: 'beam',
  at: vec(0, 1, -6),
  color: new THREE.Color('#ff2200'),
  intensity: 9,
  reach: 6,
  age: 0,
};

const pool = (budget: LightBudget = LIGHTS_AS_EVER) => {
  const scene = new THREE.Scene();

  return { scene, lights: createLightPool(scene, budget) };
};

describe('createLightPool', () => {
  it('makes every light with the game, in the scene and dark: none is added in a fight', () => {
    const { scene, lights } = pool();

    expect(lightsIn(scene)).toHaveLength(LIGHTS_AS_EVER.size);
    expect(lights.lights()).toEqual(lightsIn(scene));
    expect(lightsIn(scene).map(({ intensity }) => intensity)).toEqual([0, 0, 0, 0]);
    // Each fades with the square of the distance, as a real light.
    expect(lightsIn(scene).map(({ decay }) => decay)).toEqual([2, 2, 2, 2]);

    lights.offer(beam);
    lights.offer(blast(4, 0));
    lights.light(EYE);

    expect(lightsIn(scene)).toHaveLength(LIGHTS_AS_EVER.size);
  });

  it('lights what was offered where it is, in its colour, as strong and as far as it says', () => {
    const { lights } = pool();
    const [first, second, third] = lights.lights();

    lights.offer(blast(4, 0));
    lights.offer(beam);
    lights.light(EYE);

    // The beam's before the blast's, whatever order they were offered in (`pickLights`).
    expect(first.position.toArray()).toEqual([0, 1, -6]);
    expect(`#${first.color.getHexString()}`).toBe('#ff2200');
    expect(first.intensity).toBe(9);
    expect(first.distance).toBe(6);
    expect(second.position.toArray()).toEqual([4, 1, 0]);
    expect(`#${second.color.getHexString()}`).toBe('#ff8800');
    expect(second.intensity).toBe(40);
    expect(second.distance).toBe(12);
    expect(third.intensity).toBe(0);
  });

  it('copies an offer’s colour: the view may use it again', () => {
    const { lights } = pool();
    const offered = blast(4, 0);

    lights.offer(offered);
    lights.light(EYE);
    offered.color.set('#00ff00');

    expect(`#${lights.lights()[0].color.getHexString()}`).toBe('#ff8800');
  });

  it('lights only what this frame offered: the rest stands dark again', () => {
    const { lights } = pool();

    lights.offer(beam);
    lights.offer(blast(4, 0));
    lights.light(EYE);
    expect(lights.lights().map(({ intensity }) => intensity)).toEqual([9, 40, 0, 0]);

    lights.offer(blast(4, 0.1));
    lights.light(EYE);
    expect(lights.lights().map(({ intensity }) => intensity)).toEqual([40, 0, 0, 0]);

    lights.light(EYE);
    expect(lights.lights().map(({ intensity }) => intensity)).toEqual([0, 0, 0, 0]);
  });

  it('gives no kind more lights than the tier has for it', () => {
    const { lights } = pool();

    for (const [x, age] of [
      [10, 0.3],
      [20, 0],
      [30, 0.1],
    ]) {
      lights.offer(blast(x, age));
    }
    lights.light(EYE);

    // Two for blasts: the two youngest, the youngest first.
    expect(lights.lights().map(({ intensity }) => intensity)).toEqual([40, 40, 0, 0]);
    expect(lights.lights().map(({ position }) => position.x)).toEqual([20, 30, 0, 0]);
  });

  it('lights nothing with no light to its name (a kind the tier gives none)', () => {
    const { scene, lights } = pool({ size: 1, beams: 1, flames: 0, blasts: 0 });

    lights.offer(blast(4, 0));
    lights.light(EYE);

    expect(lightsIn(scene).map(({ intensity }) => intensity)).toEqual([0]);
  });

  it('is empty for a pool of none, and takes offers without a word', () => {
    const { scene, lights } = pool({ size: 0, beams: 0, flames: 0, blasts: 0 });

    lights.offer(beam);
    lights.light(EYE);

    expect(lightsIn(scene)).toEqual([]);
    expect(lights.lights()).toEqual([]);
  });

  it('lets go of every light, and may be told to twice', () => {
    const { scene, lights } = pool();
    const made = [...lights.lights()];
    const disposed: THREE.PointLight[] = [];
    for (const light of made) {
      light.addEventListener('dispose', () => disposed.push(light));
    }

    lights.dispose();
    lights.dispose();

    expect(scene.children).toEqual([]);
    expect(lights.lights()).toEqual([]);
    expect(disposed).toEqual(made);
    // Nothing left to light.
    lights.offer(beam);
    expect(() => lights.light(EYE)).not.toThrow();
  });
});
