import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createGrenadeView } from '@/modules/game/engine/grenades';
import { TEST_GRENADE_LAUNCHER, TEST_GRENADES, TEST_RIFLE } from '@/modules/game/lib/fixtures';
import type { Grenade, Grenades } from '@/modules/game/lib/grenades';
import { ROCKET } from '@/modules/game/lib/rockets';
import { facingAlong, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

/** A grenade of the test launcher's, in the world, at `x` along the floor, 1 m up. */
const grenade = (id: number, x: number): Grenade => ({
  id,
  weapon: TEST_GRENADE_LAUNCHER.id,
  by: ROCKET.player,
  phase: 'active',
  position: { x, y: 1, z: 0 },
  velocity: { x: 10, y: 0, z: 0 },
  orientation: UNTURNED,
  spin: ZERO,
  fuse: TEST_GRENADES.fuse,
  asleep: false,
});

const flying = (...grenades: Grenade[]): Grenades => ({ flying: grenades, nextId: 9 });

/** Every group in the scene: a grenade each. */
const groupsIn = (scene: THREE.Scene) => scene.children.filter((child) => child.type === 'Group');

const view = () => {
  const scene = new THREE.Scene();

  return {
    scene,
    grenades: createGrenadeView(scene, { weapons: [TEST_RIFLE, TEST_GRENADE_LAUNCHER] }),
  };
};

describe('createGrenadeView', () => {
  it('draws a grenade between where the step began and where it ended', () => {
    const { scene, grenades } = view();
    const turned = { ...grenade(1, 2), orientation: facingAlong({ x: 1, y: 0, z: 0 }) };
    grenades.sync({
      grenades: flying(turned),
      before: flying(grenade(1, 1)),
      alpha: 0.25,
      elapsed: 0,
    });
    const [drawn] = groupsIn(scene);

    expect(drawn.position.x).toBeCloseTo(1.25, 6);
    expect(drawn.position.y).toBeCloseTo(1, 6);
    // A quarter of the way round from unturned to facing +x: a quarter of 90° about y.
    expect(2 * Math.acos(drawn.quaternion.w)).toBeCloseTo(Math.PI / 8, 6);
    grenades.dispose();
  });

  it('draws one just thrown where it is, and lets go of one gone', () => {
    const { scene, grenades } = view();
    grenades.sync({
      grenades: flying(grenade(1, 3), grenade(2, 5)),
      before: flying(),
      alpha: 0.5,
      elapsed: 0,
    });

    expect(grenades.drawn()).toBe(2);
    expect(groupsIn(scene).map(({ position }) => position.x)).toEqual([3, 5]);

    grenades.sync({
      grenades: flying(grenade(2, 6)),
      before: flying(grenade(2, 5)),
      alpha: 1,
      elapsed: 0,
    });

    expect(grenades.drawn()).toBe(1);
    expect(groupsIn(scene)).toHaveLength(1);
    grenades.dispose();
  });

  it('blinks its light quicker as its fuse runs out', () => {
    const { scene, grenades } = view();

    /** How many times the light of a grenade with `fuse` to go blinks in a second. */
    function blinks(fuse: number): number {
      let count = 0;
      let lit = true;
      for (let n = 0; n < 600; n++) {
        grenades.sync({
          grenades: flying({ ...grenade(1, 0), fuse }),
          before: flying(),
          alpha: 1,
          elapsed: 1 / 600,
        });
        const [drawn] = groupsIn(scene);
        const light = drawn.children[2];
        const on = light.scale.x === 1;
        if (on && !lit) {
          count += 1;
        }
        lit = on;
      }

      return count;
    }

    expect(blinks(0.1)).toBeGreaterThan(blinks(TEST_GRENADES.fuse) + 3);
    grenades.dispose();
  });

  it('draws nothing for a weapon that fires no grenades, nor one there is not', () => {
    const { scene, grenades } = view();
    grenades.sync({
      grenades: flying(
        { ...grenade(1, 0), weapon: TEST_RIFLE.id },
        { ...grenade(2, 0), weapon: 'nope' },
      ),
      before: flying(),
      alpha: 1,
      elapsed: 0,
    });

    expect(grenades.drawn()).toBe(0);
    expect(groupsIn(scene)).toEqual([]);
    grenades.dispose();
  });

  it('leaves nothing in the scene once disposed', () => {
    const { scene, grenades } = view();
    grenades.sync({ grenades: flying(grenade(1, 0)), before: flying(), alpha: 1, elapsed: 0 });

    grenades.dispose();

    expect(scene.children).toEqual([]);
    expect(grenades.drawn()).toBe(0);
  });
});
