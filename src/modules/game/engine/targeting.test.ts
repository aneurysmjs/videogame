import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { INTERFACE_LAYER } from '@/modules/game/engine/layers';
import { createTargetingView, type TargetingSyncParams } from '@/modules/game/engine/targeting';
import { TEST_SALVO_LAUNCHER } from '@/modules/game/lib/fixtures';
import type { Box } from '@/modules/game/lib/level';
import type { Targeting } from '@/modules/game/lib/salvo';

/** A block a metre high, 4 m by 4 m, 10 m ahead. */
const STEP: Box = { min: { x: -2, y: 0, z: -12 }, max: { x: 2, y: 1, z: -8 } };

/** A salvo being charged on open ground, 10 m to her side. */
const CHARGING: Targeting = {
  weapon: TEST_SALVO_LAUNCHER.id,
  center: { x: 10, y: 0, z: 0 },
  radius: 2,
  charge: 0,
  lob: {
    from: { x: 0, y: 1.3, z: 0 },
    velocity: { x: 20, y: 3, z: 0 },
    gravity: 25,
    seconds: 3,
  },
};

const FRAME = 1 / 60;
const CAMERA = new THREE.PerspectiveCamera();

const view = () => {
  const scene = new THREE.Scene();
  const targeting = createTargetingView(scene, {
    weapons: [TEST_SALVO_LAUNCHER],
    ground: { halfExtent: 20, blocks: [STEP] },
  });
  const sync = (now: Targeting | null, more: Partial<TargetingSyncParams> = {}) =>
    targeting.sync({
      targeting: now,
      before: now,
      alpha: 1,
      elapsed: FRAME,
      camera: CAMERA,
      ...more,
    });

  return { scene, targeting, sync };
};

/** The circle's points as they are drawn: those its triangles use, but the ones not seen. */
const pointsOf = ({ geometry }: THREE.Mesh) => {
  const position = geometry.getAttribute('position');
  const colour = geometry.getAttribute('color');
  const { start, count } = geometry.drawRange;
  const used = new Set(geometry.index!.array.slice(start, start + count));

  return [...used]
    .filter((n) => colour.getW(n) > 0)
    .map((n) => new THREE.Vector3().fromBufferAttribute(position, n));
};

/** The colour the circle is drawn in. */
const colourOf = ({ geometry }: THREE.Mesh) => {
  const colour = geometry.getAttribute('color');

  return `#${new THREE.Color(colour.getX(0), colour.getY(0), colour.getZ(0)).getHexString()}`;
};

const opacityOf = (mesh: THREE.Mesh) => (mesh.material as THREE.Material).opacity;

describe('createTargetingView', () => {
  it('is interface, not world: everything it draws is on the interface’s layer', () => {
    const { scene, targeting, sync } = view();
    sync(CHARGING);

    const meshes: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        meshes.push(object);
      }
    });

    expect(meshes.length).toBeGreaterThanOrEqual(3);
    for (const mesh of meshes) {
      expect(mesh.layers.mask).toBe(1 << INTERFACE_LAYER);
    }
    targeting.dispose();
  });

  it('draws nothing with no salvo', () => {
    const { scene, targeting, sync } = view();
    sync(null);

    expect(scene.children.every(({ visible }) => !visible)).toBe(true);
    expect(targeting.dots()).toBe(0);
  });

  it('draws the circle round the target, as far out as its radius, just over the floor', () => {
    const { targeting, sync } = view();
    sync(CHARGING);

    const { center, radius } = CHARGING;
    const points = pointsOf(targeting.circle);
    const out = points.map(({ x, z }) => Math.hypot(x - center.x, z - center.z));
    expect(targeting.circle.visible).toBe(true);
    expect(Math.max(...out)).toBeCloseTo(radius, 5);
    expect(points.every(({ y }) => y > 0 && y < 0.1)).toBe(true);
  });

  it('lies on the top of what stands there, cut to its edges, and on the floor round it', () => {
    const { targeting, sync } = view();
    // On the block's edge: half of it over the block's top, half over the floor.
    sync({ ...CHARGING, center: { x: 2, y: 1, z: -10 } });

    const points = pointsOf(targeting.circle);
    const top = points.filter(({ y }) => y > 1 && y < 1.1);
    const floor = points.filter(({ y }) => y > 0 && y < 0.1);
    // Nothing in between: it hangs down no side of the block.
    expect(top.length + floor.length).toBe(points.length);
    expect(Math.min(...top.map(({ x }) => x))).toBeCloseTo(0, 5);
    expect(Math.max(...top.map(({ x }) => x))).toBeCloseTo(2, 5);
    // Nor under it: the floor's part is only what is beside the block.
    expect(Math.min(...floor.map(({ x }) => x))).toBeGreaterThan(1.99);
    expect(Math.max(...floor.map(({ x }) => x))).toBeCloseTo(4, 5);
  });

  it('ends where the floor does', () => {
    const { targeting, sync } = view();
    sync({ ...CHARGING, center: { x: 19, y: 0, z: 0 } });

    const across = pointsOf(targeting.circle).map(({ x }) => x);
    expect(Math.min(...across)).toBeCloseTo(17, 5);
    expect(Math.max(...across)).toBeCloseTo(20, 5);
  });

  it('glides between two steps', () => {
    const { targeting, sync } = view();
    const before = { ...CHARGING, center: { x: 8, y: 0, z: 0 } };
    sync(CHARGING, { before, alpha: 0.5 });

    const middle = pointsOf(targeting.circle)[0];
    expect(middle.x).toBeCloseTo(9, 5);
  });

  it('goes from its shot’s colour to its blast’s as it charges', () => {
    const { targeting, sync } = view();
    sync(CHARGING);
    expect(colourOf(targeting.circle)).toBe(TEST_SALVO_LAUNCHER.shot.color);

    sync({ ...CHARGING, charge: 1 });
    expect(colourOf(targeting.circle)).toBe(TEST_SALVO_LAUNCHER.shot.impactColor);
  });

  it('draws the arc while it charges only: the circle alone stays while the grenades leave', () => {
    const { targeting, sync } = view();
    sync(CHARGING);
    expect(targeting.dots()).toBeGreaterThan(5);

    sync({ ...CHARGING, lob: null });
    expect(targeting.dots()).toBe(0);
    expect(targeting.circle.visible).toBe(true);
  });

  it('draws the arc alone for a grenade about to be thrown, ending where it first lands', () => {
    const { scene, targeting, sync } = view();
    sync({ ...CHARGING, radius: 0 });

    expect(targeting.dots()).toBeGreaterThan(5);
    expect(targeting.circle.visible).toBe(false);
    expect(scene.children.filter(({ visible }) => visible)).toHaveLength(1);

    // Thrown: gone at once.
    sync(null);
    expect(targeting.dots()).toBe(0);
    expect(scene.children.every(({ visible }) => !visible)).toBe(true);
  });

  it('comes in at once, stays as solid while it is held, and fades once it is over', () => {
    const { targeting, sync } = view();
    for (let n = 0; n < 10; n++) {
      sync(CHARGING);
    }
    // Solid, frame after frame: it never flickers.
    for (let n = 0; n < 30; n++) {
      sync(CHARGING);
      expect(opacityOf(targeting.circle)).toBe(1);
    }

    sync(null);
    expect(targeting.circle.visible).toBe(true);
    expect(opacityOf(targeting.circle)).toBeLessThan(1);
    expect(targeting.dots()).toBe(0);

    sync(null, { elapsed: 1 });
    expect(targeting.circle.visible).toBe(false);
  });

  it('holds still while the game does', () => {
    const { targeting, sync } = view();
    sync(CHARGING);
    const solid = opacityOf(targeting.circle);
    sync(CHARGING, { elapsed: 0 });

    expect(opacityOf(targeting.circle)).toBe(solid);
  });

  it('makes nothing as it is drawn, and leaves nothing behind', () => {
    const { scene, targeting, sync } = view();
    const made = scene.children.length;
    const released: string[] = [];
    targeting.circle.geometry.addEventListener('dispose', () => released.push('geometry'));
    (targeting.circle.material as THREE.Material).addEventListener('dispose', () =>
      released.push('material'),
    );

    for (let n = 0; n < 20; n++) {
      sync({ ...CHARGING, charge: n / 20 });
    }
    expect(scene.children).toHaveLength(made);

    targeting.dispose();
    expect(scene.children).toHaveLength(0);
    expect(released.sort()).toEqual(['geometry', 'material']);
  });
});
